/*
 * BIG BROTHER 23 CUSTOM SIMULATOR — V7
 * BrantSteele-style presentation + custom social setup.
 * V7 adds:
 *   - official BB19 competition names/descriptions
 *   - editable starting relationships
 *   - editable custom alliances
 *   - separate Teams and Alliances
 */
(() => {
  const STORAGE_KEY = "bb19CustomSimulatorBrantsteeleV16";
  const LEGACY_STORAGE_KEYS = ["bb19CustomSimulatorBrantsteeleV14","bb19CustomSimulatorBrantsteeleV13","bb19CustomSimulatorBrantsteeleV12","bb19CustomSimulatorBrantsteeleV11","bb19CustomSimulatorBrantsteeleV10","bb19CustomSimulatorBrantsteeleV9","bb19CustomSimulatorBrantsteeleV8","bb19CustomSimulatorBrantsteeleV7"];
  const REVEAL_KEY = "bb19CustomSimulatorBrantsteeleV16Index";
  let state = GameState.createInitialState(BB19_CONFIG);
  let history = [];
  let pointer = -1;
  let activeTab = "event";

  const $ = id => document.getElementById(id);
  const castGrid = $("castGrid"), teamsGrid = $("teamsGrid"), validity = $("validity"), toast = $("toast");
  const setupView = $("setupView"), seasonView = $("seasonView");
  const seasonHeading = $("seasonHeading"), seasonStatusLine = $("seasonStatusLine");
  const eventPanel = $("eventPanel"), eventTitle = $("eventTitle"), eventKicker = $("eventKicker"), eventBody = $("eventBody");
  const eventCounter = $("eventCounter"), timeline = $("timeline"), memoryWall = $("memoryWall"), tabContent = $("tabContent");
  const previousBtn = $("previousBtn"), nextBtn = $("nextBtn"), revealWeekBtn = $("revealWeekBtn"), revealSeasonBtn = $("revealSeasonBtn");
  const relationshipsGrid = $("relationshipsGrid"), allianceSetup = $("allianceSetup");
  const liveFeedsToggle=$("liveFeedsToggle"), liveFeedPromptPanel=$("liveFeedPromptPanel");
  const demoNames = [["Tucker","Player"],["Grace","Player"],["Antonio","Player"],["Riley","Player"],["Aly","Player"],["Stephanie","Player"],["Jordan","Player"],["Morgan","Player"],["Cameron","Player"],["Taylor","Player"],["Alex","Player"],["Casey","Player"],["Drew","Player"],["Jamie","Player"],["Logan","Player"],["Parker","Player"],["Quinn","Player"]];
  const REL_KEYS = ["friendship","trust","loyalty","rivalry","respect","attraction"];
  const REL_LABELS = {friendship:"Friendship",trust:"Trust",loyalty:"Loyalty",rivalry:"Rivalry",respect:"Respect",attraction:"Attraction"};
  const REL_TYPES = ["Unspecified","Showmance","Bromance","Best Friends","Close Friends","Allies","Rivalry","Mentor / Mentee","Family","Frenemies","Secret Pair","Other"];
  const ALLIANCE_TYPES = ["Majority Alliance","Core Alliance","Final Two","Final Three","Girls' Alliance","Guys' Alliance","Secret Alliance","Side Alliance","Team","Custom"];

  const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;", "'":"&#039;"}[c]));
  const name = h => `${h?.firstName||""} ${h?.lastName||""}`.trim() || `Houseguest ${h?.slot||""}`;
  const displayName = h => {
    if (!h) return "Houseguest";
    if (String(h.displayName || "").trim()) return String(h.displayName).trim();
    const current = h.id ? state.houseguests.find(x => x.id === h.id) : null;
    if (String(current?.displayName || "").trim()) return String(current.displayName).trim();
    return String(h.firstName || "").trim() || name(h);
  };
  const displayText = text => {
    let out = String(text ?? "");

    // Event/state records store intendedTarget as a Houseguest ID (for example
    // "hg-11"). Resolve that ID before rendering the Target panel so the UI
    // shows the actual Houseguest name instead of the internal ID.
    const direct = (state.houseguests || []).find(h => h.id === out);
    if (direct) return displayName(direct);

    // Also resolve IDs embedded inside target-history style text.
    [...(state.houseguests || [])]
      .sort((a,b)=>String(b.id || "").length-String(a.id || "").length)
      .forEach(h=>{
        if (h.id) out=out.split(h.id).join(displayName(h));
      });

    // Preserve the existing full-name -> display-name conversion.
    [...(state.houseguests || [])]
      .sort((a,b)=>name(b).length-name(a).length)
      .forEach(h=>{
        const full=name(h), short=displayName(h);
        if(full && short && full!==short) out=out.split(full).join(short);
      });
    return out;
  };
  const byId = (view,id) => {
    const snap = view?.houseguests?.find(h=>h.id===id);
    const live = state.houseguests.find(h=>h.id===id);
    if (!snap) return live;
    // Event snapshots intentionally preserve the state at that moment, but
    // portraits are presentation assets and may have been added/edited in the
    // setup cast after an older snapshot was created. Fill a missing snapshot
    // portrait from the current cast without changing any game-state values.
    if (!snap.portraitUrl && live?.portraitUrl) return {...snap, portraitUrl:live.portraitUrl};
    return snap;
  };
  const ordinal = n => SeasonEngine.ordinal(n);
  const weekLabel = w => w === "Final" ? "FINALE" : w === 0 ? "MOVE-IN" : `WEEK ${w}`;
  const toastMsg = m => { toast.textContent=m; toast.classList.add("show"); clearTimeout(toastMsg.t); toastMsg.t=setTimeout(()=>toast.classList.remove("show"),2200); };

  function portrait(h, cls="event-portrait") {
    if (!h) return `<div class="${cls} placeholder-portrait">?</div>`;
    return h.portraitUrl ? `<img class="${cls}" src="${esc(h.portraitUrl)}" alt="${esc(name(h))}" onerror="this.onerror=null;this.replaceWith(Object.assign(document.createElement('div'),{className:'${cls} placeholder-portrait',textContent:'?'}))">` : `<div class="${cls} placeholder-portrait">?</div>`;
  }
  function playerCard(h, role="", fullName=false) { return `<div class="player-card"><div class="portrait-box">${portrait(h)}</div><strong>${esc(fullName ? name(h) : displayName(h))}</strong>${role?`<span>${esc(role)}</span>`:""}</div>`; }

  function findPlayers(entry, view) {
    const d = entry.data || {};
    const ids = [];
    [d.participants,d.nomineeIds,d.voterIds,d.finalistIds].forEach(a=>(a||[]).forEach(id=>ids.push(id)));
    if(d.winnerId) ids.push(d.winnerId); if(d.afpId) ids.push(d.afpId); if(d.hohId) ids.push(d.hohId); if(d.evictedId) ids.push(d.evictedId); if(d.runnerUpId) ids.push(d.runnerUpId); if(d.thirdPlaceId) ids.push(d.thirdPlaceId);
    return [...new Set(ids)].map(id=>byId(view,id)).filter(Boolean);
  }

  function competitionCard(entry) {
    // Always resolve the official competition directly from the BB19 schedule
    // as a fallback. This makes the description independent of which event
    // renderer created the history record.
    const c = entry.competition || {};
    const official = BB19_CONFIG.competitionSchedule?.find(x => Number(x.week) === Number(entry.week) && x.type === entry.type);
    const nameValue = c.name || c.label || official?.name;
    if(!nameValue) return "";
    const description = c.description || official?.description || "";
    const category = c.category || official?.category || "general";
    const type = entry.type === "veto" ? "POWER OF VETO" : entry.type?.includes("hoh") ? "HEAD OF HOUSEHOLD" : entry.type === "wildcard" ? "WILDCARD" : entry.type?.includes("final-hoh") ? "FINAL HOH" : "COMPETITION";
    return `<section class="competition-card">
      <div class="competition-top"><span class="competition-kicker">${esc(type)}</span><span class="official-badge">REAL BB19 COMPETITION</span></div>
      <h3>${esc(nameValue)}</h3>
      <div class="competition-meta"><span>${esc(String(category).toUpperCase())}</span><span>WEEK ${esc(entry.week)}</span></div>
      <p>${esc(description)}</p>
    </section>`;
  }

  function targetPanel(d, view) {
    const target = d.intendedTarget || view?.intendedTarget;
    const backdoor = byId(view, d.backdoorTargetId || view?.backdoorTargetId);
    if (!target && !backdoor) return "";
    return `<section class="target-panel">
      ${target ? `<div><span>HOH'S INTENDED TARGET</span><strong>${esc(displayText(target))}</strong></div>` : ""}
      ${backdoor ? `<div><span>POTENTIAL BACKDOOR TARGET</span><strong>${esc(displayName(backdoor))}</strong></div>` : ""}
    </section>`;
  }

  function liveFeedCard(entry) {
    const d=entry.data||{}, items=d.feedItems||[], context=d.contextNotes||[];
    const participantIds=[...new Set(items.flatMap(x=>x.participants||[]))];
    const pics=participantIds.map(id=>byId(entry.snapshot,id)).filter(Boolean);
    return `<section class="daily-feed-page">
      <div class="daily-feed-header"><div><span>BIG BROTHER LIVE FEED HIGHLIGHTS</span><h3>Big Brother Live Feed Highlights – ${esc(d.day||entry.day||"")}</h3><p>Week ${esc(entry.week)} · Chronological daily recap</p></div><div class="feed-count">${items.length}<small>updates</small></div></div>
      ${context.length?`<details class="feed-context"><summary>Story context used for this day's feeds</summary>${context.map(c=>`<p><strong>${esc(c.label)}:</strong> ${esc(c.text)}</p>`).join("")}</details>`:""}
      <div class="daily-feed-cast">${pics.slice(0,12).map(p=>`<div class="daily-feed-person">${portrait(p,"daily-feed-portrait")}<span>${esc(displayName(p))}</span></div>`).join("")}</div>
      <div class="daily-feed-updates">${items.map(x=>`<article class="feed-update ${x.kind==='feed-break'?'feed-break':''}"><time>${esc(x.time)}</time><div>${Array.isArray(x.dialogue)&&x.dialogue.length?x.dialogue.map(l=>`<p><strong>${esc(l.speaker)}:</strong> ${esc(displayText(l.text))}</p>`).join(""):`<p>${esc(displayText(x.text))}</p>`}${(x.participants||[]).length?`<small>${x.location?`${esc(x.location)} · `:""}${(x.participants||[]).map(id=>byId(entry.snapshot,id)).filter(Boolean).map(p=>esc(displayName(p))).join(" · ")}</small>`:""}</div></article>`).join("")}</div>
    </section>`;
  }

  function juryVoteScreen(entry, view) {
    const d = entry.data || {};
    const finalistIds = d.finalistIds || entry.finalistIds || [];
    const finalists = finalistIds.map(id => byId(view, id)).filter(Boolean);
    const votes = d.votes || entry.votes || [];
    const fallbackFinalists = finalists.length ? finalists : (view?.houseguests || []).filter(h => h.active).slice(0,2);
    const finalCards = fallbackFinalists.map(h => playerCard(h, "FINALIST", true)).join("");
    const voteRows = votes.map(v => {
      const juror = byId(view, v.voterId);
      const target = byId(view, v.targetId);
      if (!juror || !target) return "";
      return `<article class="jury-vote-row">
        <div class="jury-voter">
          <div class="jury-vote-person-portrait">${portrait(juror,"jury-vote-portrait")}</div>
          <div><span>JUROR</span><strong>${esc(displayName(juror))}</strong></div>
        </div>
        <div class="jury-vote-arrow">VOTES FOR<br><b>WINNER</b></div>
        <div class="jury-target">
          <div class="jury-vote-person-portrait">${portrait(target,"jury-vote-portrait")}</div>
          <div><span>VOTED FOR</span><strong>${esc(displayName(target))}</strong></div>
        </div>
      </article>`;
    }).join("");
    return `<section class="jury-vote-screen">
      <header class="jury-vote-screen-header">
        <div class="jury-vote-screen-kicker">THE FINAL TWO</div>
        <h3>FINALISTS</h3>
        <p>These two Houseguests are competing to become the winner of Big Brother.</p>
      </header>
      <div class="jury-finalists jury-finalists-screen">${finalCards}</div>
      <header class="jury-vote-screen-header jury-voting-header">
        <div class="jury-vote-screen-kicker">JURY VOTING</div>
        <h3>HOW THE JURY VOTED</h3>
        <p>Each juror's vote is shown below with both Houseguest portraits.</p>
      </header>
      <div class="jury-vote-list">${voteRows || `<div class="jury-no-votes">No jury votes were recorded for this event.</div>`}</div>
    </section>`;
  }

  function eventData(entry, view) {
    const d = entry.data || {};
    const finalNames = entry.phase === "finale" || entry.type === "winner";
    const card = (h, role="") => playerCard(h, role, finalNames);
    // Every competition, including POV, gets its official competition card
    // and description. The POV event still shows only the winner portrait
    // beneath the card, rather than the full POV field.
    let body = competitionCard(entry);
    if (["nominations","pov-players","veto-ceremony"].includes(entry.type)) body += targetPanel(d, view);
    if (entry.type === "team-safety") {
      const ids = d.safeMemberIds || d.participants || [];
      const members = ids.map(id=>byId(view,id)).filter(Boolean);
      body += `<section class="team-safety-panel">
        <div class="team-safety-heading">
          <span class="ceremony-label">TEAM SAFETY</span>
          <h3>${esc(d.teamName || "Team")} — ALL REMAINING MEMBERS SAFE</h3>
          <p>${esc((entry.lines||[])[0] || "Every remaining member of the HOH's team is safe from nomination.")}</p>
        </div>
        <div class="team-safety-members">${members.map(h=>card(h,"SAFE")).join("")}</div>
      </section>`;
      return body;
    }
    if (entry.type === "wildcard") {
      const winnerId = d.winnerId || entry.winnerId || entry.competition?.winner?.id;
      const winner = byId(view, winnerId);
      const teams = d.wildcardTeams || [];
      body += `<section class="wildcard-panel">
        <div class="wildcard-heading">
          <span class="ceremony-label">WILDCARD COMPETITION</span>
          <p>Three teams not protected by Team Safety each send one Houseguest to compete for individual safety.</p>
        </div>
        <div class="wildcard-competitors">${teams.map(t=>{
          const h=byId(view,t.competitorId);
          return h ? `<div class="wildcard-team"><div class="wildcard-team-name">${esc(t.teamName)}</div>${card(h,"COMPETITOR")}</div>` : "";
        }).join("")}</div>
        ${winner ? `<div class="wildcard-result"><div class="ceremony-label">WILDCARD WINNER</div>${card(winner,d.safetyAccepted?"SAFE":"WINNER")}</div>` : ""}
        <div class="wildcard-decision">${esc((entry.lines||[]).slice(2).join(" ") || (d.safetyAccepted ? "Individual safety accepted." : "Individual safety declined."))}</div>
      </section>`;
      return body;
    }
    if (entry.type === "teams" || entry.type === "team-draft") {
      const teams = d.teams || view?.teams || [];
      if (entry.type === "teams") {
        body += `<div class="teams-sim-grid">${teams.map(t=>`<section class="team-sim-card"><h3>${esc(t.name)}</h3><div class="team-sim-captain">${t.captainId?card(byId(view,t.captainId),"TEAM CAPTAIN"):""}</div><div class="team-sim-members">${(t.memberIds||[]).map(id=>card(byId(view,id),id===t.captainId?"CAPTAIN":"TEAMMATE")).join("")}</div></section>`).join("")}</div>`;
      } else {
        const cap=byId(view,d.winnerId);
        body += `<div class="hero-players">${cap?card(cap,"TEAM CAPTAIN"):""}</div>`;
      }
      return body;
    }
    if (["bb-bucks","bb-bucks-envelopes","veto-derby","veto-derby-result","chopping-block-roulette","coin-of-destiny","coin-renomination"].includes(entry.type)) {
      const winner=byId(view,d.winnerId);
      if (entry.type === "bb-bucks" || entry.type === "bb-bucks-envelopes") {
        const rows=(d.participants||[]).map((id,i)=>{const h=byId(view,id);const award=entry.type === "bb-bucks" ? (i<3?100:i<6?75:50) : null;return `<div class="bucks-row">${portrait(h,"vote-portrait")}<strong>${esc(displayName(h))}</strong><span>${entry.type === "bb-bucks" ? `+${award} BB Bucks` : "BONUS BB BUCKS"}</span></div>`}).join("");
        body += `<div class="bucks-list">${rows}</div>`;
      } else if (winner) {
        body += `<div class="hero-players">${card(winner, entry.type==="coin-of-destiny"?"COIN HOLDER":entry.type==="veto-derby-result"?"SECOND VETO":"POWER WINNER")}</div>`;
      }
      return body;
    }
    if (entry.type === "friendship-bracelets") {
      const recipients=(d.recipientIds||[]).map(id=>byId(view,id)).filter(Boolean);
      const entrant=byId(view,d.winnerId);
      const remaining=(d.participants||[]).map(id=>byId(view,id)).filter(h=>h && !(d.recipientIds||[]).includes(h.id));
      body += `<div class="ceremony-layout">
        <div class="ceremony-role-section"><div class="ceremony-label">17TH HOUSEGUEST</div><div class="ceremony-hoh">${card(entrant,"BRACELET GIVER")}</div></div>
        <div class="ceremony-arrow">▼</div>
        <div class="ceremony-role-section"><div class="ceremony-label">8 FRIENDSHIP BRACELETS — SAFE</div><div class="ceremony-players">${recipients.map(h=>card(h,"SAFE")).join("")}</div></div>
        <div class="ceremony-arrow">▼</div>
        <div class="ceremony-role-section"><div class="ceremony-label">8 HOUSEGUESTS WITHOUT BRACELETS</div><div class="ceremony-players">${remaining.map(h=>card(h,"MUST COMPETE")).join("")}</div></div>
      </div>`;
      return body;
    }
    if (entry.type === "hit-the-road") {
      const winner=byId(view,d.winnerId);
      const nominees=(d.nomineeIds||[]).map(id=>byId(view,id)).filter(Boolean);
      body += `<div class="ceremony-layout">
        <div class="ceremony-role-section"><div class="ceremony-label">HIT THE ROAD WINNER — SAFE</div><div class="ceremony-hoh">${card(winner,"SAFE")}</div></div>
        <div class="ceremony-arrow">▼</div>
        <div class="ceremony-role-section"><div class="ceremony-label">3 OPENING NOMINEES</div><div class="ceremony-players">${nominees.map(h=>card(h,"NOMINEE")).join("")}</div></div>
      </div>`;
      return body;
    }
    if (entry.type === "self-eviction") {
      const walker=byId(view,d.selfEvictedId);
      body += `<div class="eviction-result self-eviction-result">${walker ? card(walker,"SELF-EVICTED") : ""}<div class="eviction-vote-count"><strong>${esc(displayName(walker))}</strong> has chosen to leave the Big Brother house. This is a walk, not a normal eviction. The self-evicted Houseguest is permanently recorded in 16th place and is not a jury member.</div></div>`;
      return body;
    }
    if (entry.type === "battleback-vote") {
      const records = d.voteRecords || [];
      const challenger = byId(view, d.challengerId);
      body += `<div class="battleback-vote-result"><div class="hero-players">${challenger ? card(challenger,"HOUSE CHALLENGER") : ""}</div><div class="vote-list battleback-votes">${records.map(v=>{const voter=byId(view,v.voterId),target=byId(view,v.targetId);return `<div class="vote-row"><div class="vote-person">${portrait(voter,"vote-portrait")}<strong>${esc(displayName(voter))}</strong></div><div class="vote-arrow">VOTES FOR</div><div class="vote-person target">${portrait(target,"vote-portrait")}<strong>${esc(displayName(target))}</strong></div></div>`}).join("")}</div></div>`;
      return body;
    }
    if (entry.type === "eviction-voting") {
      const votes = d.votes || view?.evictionVotes || [];
      body += `<div class="vote-list">${votes.map(v=>{const voter=byId(view,v.voterId),target=byId(view,v.targetId);return `<div class="vote-row"><div class="vote-person">${portrait(voter,"vote-portrait")}<strong>${esc(displayName(voter))}</strong></div><div class="vote-arrow">VOTES TO EVICT</div><div class="vote-person target">${portrait(target,"vote-portrait")}<strong>${esc(displayName(target))}</strong></div></div>`}).join("")}</div>`;
      return body;
    }
    if (entry.type === "jury-vote") {
      const votes = d.votes || [];
      const finalistIds = d.finalistIds || [];
      const finalists = finalistIds.map(id=>byId(view,id)).filter(Boolean);
      const jurors = votes.map(v=>byId(view,v.voterId)).filter(Boolean);
      body += `<section class="jury-vote-panel">
        <div class="jury-finalists-heading">
          <span class="ceremony-label">FINAL TWO</span>
          <h3>THE FINALISTS</h3>
          <p>The Jury will now vote for the winner of Big Brother.</p>
        </div>
        <div class="jury-finalists">${finalists.map(h=>card(h,"FINALIST")).join("")}</div>
        <div class="jury-vote-heading">
          <span class="ceremony-label">JURY VOTING</span>
          <h3>HOW EACH JUROR VOTED</h3>
        </div>
        <div class="jury-vote-list">${votes.map(v=>{const juror=byId(view,v.voterId),target=byId(view,v.targetId);return `<div class="jury-vote-row">
          <div class="jury-voter">${portrait(juror,"jury-vote-portrait")}<div><span>JUROR</span><strong>${esc(displayName(juror))}</strong></div></div>
          <div class="jury-vote-arrow">VOTES FOR<br><b>WINNER</b></div>
          <div class="jury-target">${portrait(target,"jury-vote-portrait")}<div><span>VOTED FOR</span><strong>${esc(displayName(target))}</strong></div></div>
        </div>`}).join("")}</div>
      </section>`;
      return body;
    }
    if (entry.type === "eviction") {
      const evicted = byId(view, d.evictedId);
      const rawVotes = d.votes || view?.evictionVotes || [];
      let a = Number(d.evictedVoteCount ?? NaN);
      let b = Number(d.stayVoteCount ?? NaN);
      if (!Number.isFinite(a) || !Number.isFinite(b)) {
        const counts = {};
        rawVotes.forEach(v => { counts[v.targetId] = (counts[v.targetId] || 0) + 1; });
        a = evicted ? Number(counts[evicted.id] || 0) : 0;
        const nomineeIds = d.nomineeIds || view?.nominees || [];
        const stayId = nomineeIds.find(id => id !== evicted?.id);
        b = stayId ? Number(counts[stayId] || 0) : 0;
      }
      const tieBreaker= d.tieBreakVoteId ? byId(view,d.tieBreakVoteId) : null;
      body += `<div class="eviction-result">${evicted ? card(evicted,"EVICTED") : ""}<div class="eviction-vote-count">By a vote of <strong>${a} to ${b}</strong>, ${esc(displayName(evicted))}, you have been evicted.${tieBreaker ? ` <div class="tie-break-note"><strong>HOH TIE-BREAKER:</strong> ${esc(displayName(tieBreaker))} was evicted by ${esc(displayName(byId(view,d.hohId)))}.</div>` : ""}</div></div>`;
      return body;
    }
    const players = findPlayers(entry,view);
    if (entry.type === "nominations") {
      const hoh = byId(view, d.hohId);
      const nomineeIds = d.nomineeIds || view?.nominees || [];
      const nominees = nomineeIds.map(id => byId(view, id)).filter(Boolean);
      body += `<div class="ceremony-layout">
        <div class="ceremony-role-section">
          <div class="ceremony-label">HEAD OF HOUSEHOLD</div>
          <div class="ceremony-hoh">${card(hoh, "HOH")}</div>
        </div>
        <div class="ceremony-arrow">▼</div>
        <div class="ceremony-role-section">
          <div class="ceremony-label">NOMINEES</div>
          <div class="ceremony-players">${nominees.map(h=>card(h,"NOMINEE")).join("")}</div>
        </div>
      </div>`;
    } else if (entry.type === "veto-ceremony") {
      const hoh = byId(view, d.hohId);
      const holder = byId(view, d.winnerId);
      const nomineeIds = d.finalNomineeIds || d.nomineeIds || view?.nominees || [];
      const nominees = nomineeIds.map(id => byId(view, id)).filter(Boolean);
      const combinedTop = holder && hoh && holder.id === hoh.id;
      body += `<div class="ceremony-layout veto-ceremony-layout">
        <div class="ceremony-role-section">
          <div class="ceremony-label">${combinedTop ? "HEAD OF HOUSEHOLD / POV HOLDER" : "HEAD OF HOUSEHOLD"}</div>
          <div class="ceremony-hoh">${card(hoh, combinedTop ? "HOH / POV HOLDER" : "HOH")}</div>
        </div>
        ${combinedTop ? "" : `<div class="ceremony-arrow">▼</div><div class="ceremony-role-section"><div class="ceremony-label">NOMINEES</div><div class="ceremony-players">${nominees.map(h=>card(h,"NOMINEE")).join("")}</div></div><div class="ceremony-arrow">▼</div><div class="ceremony-role-section"><div class="ceremony-label">POV HOLDER</div><div class="ceremony-players">${card(holder,"POV HOLDER")}</div></div>`}
        ${combinedTop ? `<div class="ceremony-arrow">▼</div>` : ""}
        <div class="ceremony-role-section"><div class="ceremony-label">${combinedTop ? "FINAL NOMINEES" : (d.vetoUsed ? "FINAL NOMINEES" : "NOMINEES")}</div><div class="ceremony-players">${nominees.map(h=>card(h,"NOMINEE")).join("")}</div></div>
      </div>`;
    } else if (entry.type === "pov-players") {
      const hoh = byId(view, d.hohId);
      const nomineeIds = d.nomineeIds || [];
      const nominees = nomineeIds.map(id=>byId(view,id)).filter(Boolean);
      const picked = (d.povPlayers || []).map(id=>byId(view,id)).filter(h=>h && h.id!==d.hohId && !nomineeIds.includes(h.id));
      body += `<div class="pov-picked-layout">
        <div class="ceremony-role-section">
          <div class="ceremony-label">AUTOMATIC PLAYERS</div>
          <div class="ceremony-players">${card(hoh,"HOH")} ${nominees.map(h=>card(h,"NOMINEE")).join("")}</div>
        </div>
        <div class="ceremony-arrow">+</div>
        <div class="ceremony-role-section">
          <div class="ceremony-label">POV PICKED PLAYERS</div>
          <div class="ceremony-players">${picked.map(h=>card(h,"PICKED")).join("")}</div>
        </div>
      </div>`;
    } else if (entry.type === "veto") {
      const winnerId = d.winnerId || entry.winnerId || entry.competition?.winner?.id;
      const winner = byId(view, winnerId);
      if (winner) body += `<div class="hero-players veto-winner-only">${card(winner,"POV WINNER")}</div>`;
    } else if (entry.type === "wildcard") {
      const winnerId = d.winnerId || entry.winnerId || entry.competition?.winner?.id;
      const winner = byId(view, winnerId);
      if (winner) body += `<div class="hero-players wildcard-winner-only">${card(winner,"WILDCARD WINNER")}</div>`;
    } else if (players.length) {
      // Competition result screens show the winner only. The full player pool
      // remains stored in the event data, but is not presented here.
      const winnerOnlyTypes = new Set([
        "hoh", "hoh-de", "pov", "pov-de",
        "final-hoh-1", "final-hoh-2", "final-hoh-3"
      ]);
      if (winnerOnlyTypes.has(entry.type)) {
        const winnerId = d.winnerId || entry.winnerId || entry.competition?.winner?.id;
        const winner = byId(view, winnerId);
        if (winner) body += `<div class="hero-players competition-winner-only">${card(winner, entry.type.includes("hoh") ? "HOH WINNER" : "POV WINNER")}</div>`;
      } else {
        body += `<div class="hero-players">${players.map(h=>card(h,h.id===d.winnerId?"WINNER":"")).join("")}</div>`;
      }
    }
    return body;
  }

  function eventText(entry) {
    const fullFinal = entry.phase === "finale" || entry.type === "winner";
    const lines=(entry.lines||[]).map(x=>`<li>${esc(fullFinal ? x : displayText(x))}</li>`).join("");
    return lines ? `<ul class="event-lines">${lines}</ul>` : "";
  }
  function renderEvent(index) {
    if(index < 0 || !history[index]) {
      eventKicker.textContent="READY TO SIMULATE"; eventTitle.textContent="Your season is ready";
      eventBody.innerHTML=`<div class="empty-event"><div class="empty-icon">BB</div><h2>Click Simulate Season</h2><p>Events will appear here one at a time in classic BrantSteele-style order.</p></div>`;
      eventCounter.textContent="0 / 0"; return;
    }
    const e=history[index], view=e.snapshot;
    eventKicker.textContent=`${weekLabel(e.week)}  •  ${(e.phase||"EVENT").replaceAll("-"," ").toUpperCase()}`;
    if(e.type==="winner"){
      eventKicker.textContent="FINALE  •  RESULTS";
      eventTitle.textContent="Final Placements";
      const final=(view?.houseguests||state.houseguests).slice().sort((a,b)=>(a.placement||99)-(b.placement||99));
      eventBody.innerHTML=finalPlacementsScreen(final, state.finale||{}, view);
    } else {
      eventTitle.textContent=e.title;
      eventBody.innerHTML=(e.type==="live-feed"||e.type==="live-feed-day") ? liveFeedCard(e) : ((e.type==="jury-vote"||e.type==="jury-voting") ? juryVoteScreen(e,view) : `${eventData(e,view)}${eventText(e)}`);
    }
    eventCounter.textContent=`${index+1} / ${history.length}`;
  }
  function statusBadge(h,view){
    if(!h.active){if(h.selfEvicted)return `<span class="pill out">SELF-EVICTED</span>`;if(h.placement===1)return `<span class="pill winner">WINNER</span>`;if(h.placement===2)return `<span class="pill runner">RUNNER-UP</span>`;if(h.juryMember)return `<span class="pill jury">JURY · ${ordinal(h.placement)}</span>`;return `<span class="pill out">${ordinal(h.placement)}</span>`;}
    if(view?.currentHOH===h.id)return `<span class="pill hoh">HOH</span>`;
    if(view?.nominees?.includes(h.id))return `<span class="pill nom">NOMINATED</span>`;
    if(view?.povPlayers?.includes(h.id))return `<span class="pill pov">POV</span>`;
    return `<span class="pill in">IN HOUSE</span>`;
  }
  function renderMemory(view=history[pointer]?.snapshot || null){
    const source=view?.houseguests||history[0]?.snapshot?.houseguests||state.houseguests.map(h=>({...h,active:true,evicted:false,juryMember:false,placement:null}));
    const active=source.filter(h=>h.active), out=source.filter(h=>!h.active).sort((a,b)=>(a.placement||99)-(b.placement||99));
    memoryWall.innerHTML=`<div class="wall-section"><h3>IN THE HOUSE · ${active.length}</h3><div class="memory-grid">${active.map(h=>`<div class="memory-card">${portrait(h,"memory-portrait")}<div>${esc(name(h))}</div>${statusBadge(h,view)}</div>`).join("")}</div></div><div class="wall-section"><h3>ELIMINATED</h3><div class="memory-grid eliminated">${out.map(h=>`<div class="memory-card">${portrait(h,"memory-portrait")}<div>${esc(name(h))}</div>${statusBadge(h,view)}</div>`).join("")}</div></div>`;
  }
  function renderTimeline(){timeline.innerHTML=history.map((e,i)=>{const revealed=i<=pointer;const title=revealed?e.title:"Locked Event";const week=revealed?weekLabel(e.week):"UNREVEALED";return `<button class="timeline-item ${i===pointer?"selected":""} ${revealed?"revealed":"locked"}" data-index="${i}"><span>${i+1}</span><div><strong>${esc(title)}</strong><small>${esc(week)}</small></div></button>`;}).join("");}
  function resultsUnlocked(){return pointer>=0&&pointer===history.length-1&&history[pointer]?.type==="winner";}
  function placementVoteText(h, final, finale) {
    if (!h) return "";
    if (h.placement === 1 || h.placement === 2) {
      const juryEvent = history.slice().reverse().find(e => e.type === "jury-vote" || e.type === "jury-voting");
      const votes = juryEvent?.data?.votes || juryEvent?.votes || [];
      const count = votes.filter(v => v.targetId === h.id).length;
      return `${count} Vote${count === 1 ? "" : "s"}`;
    }
    if (h.selfEvicted) return "Self-Evicted";
    if (h.placement === 3) return "1-0 Vote";

    const evictionEvent = history.slice().reverse().find(e =>
      e.type === "eviction" &&
      (e.data?.evictedId || e.evictedId) === h.id
    );
    if (evictionEvent) {
      const d = evictionEvent.data || evictionEvent;
      let out = Number(d.evictedVoteCount);
      let stay = Number(d.stayVoteCount);
      if (!Number.isFinite(out) || !Number.isFinite(stay)) {
        const votes = d.votes || [];
        const counts = {};
        votes.forEach(v => { counts[v.targetId] = (counts[v.targetId] || 0) + 1; });
        out = Number(counts[h.id] || 0);
        const nomineeIds = d.nomineeIds || [];
        const stayId = nomineeIds.find(id => id !== h.id);
        stay = stayId ? Number(counts[stayId] || 0) : 0;
      }
      if (Number.isFinite(out) && Number.isFinite(stay)) {
        return `${out}-${stay} Vote`;
      }
    }
    return "";
  }

  function finalPlacementsScreen(final, finale, sourceView) {
    const sorted = final.slice().sort((a,b) => (a.placement || 99) - (b.placement || 99));
    const cards = sorted.map(h => {
      const p = Number(h.placement);
      let placeLabel = p === 1 ? "Winner" : p === 2 ? "Runner Up" : p === 3 ? "3rd Place" : p === 4 ? "4th Place" : p === 5 ? "5th Place" : p === 6 ? "6th Place" : p === 7 ? "7th Place" : p === 8 ? "8th Place" : p === 9 ? "9th Place" : p === 10 ? "10th Place" : p === 11 ? "11th Place" : p === 12 ? "12th Place" : p === 13 ? "13th Place" : p === 14 ? "14th Place" : p === 15 ? "15th Place" : p === 16 ? "16th Place" : "17th Place";
      const voteText = placementVoteText(h, sorted, finale);
      return `<article class="final-placement-card">
        ${portrait(h,"final-placement-portrait")}
        <div class="final-placement-name">${esc(name(h))}</div>
        <div class="final-placement-place">${placeLabel}</div>
        <div class="final-placement-votes">${esc(voteText)}</div>
      </article>`;
    }).join("");
    return `<section class="final-placements-screen">
      <div class="final-placements-grid">${cards}</div>
    </section>`;
  }

  function renderStats(){
    if(!resultsUnlocked()){
      tabContent.innerHTML=`<div class="tab-panel results-locked"><div class="results-lock-icon">🔒</div><h2>Season Results Locked</h2><p>The final placements and winner stay hidden until you actually reach the final winner reveal.</p></div>`;
      return;
    }
    const final=state.houseguests.slice().sort((a,b)=>(a.placement||99)-(b.placement||99));
    const f=state.finale||{};
    const winner=byId(null,f.winnerId);
    const runner=byId(null,f.runnerUpId);
    const afp=byId(null,f.americasFavoriteId);
    const summaryCard=(h,label,sub)=>h?`<article class="overall-result-card">${portrait(h,"overall-result-portrait")}<div class="overall-result-label">${esc(label)}</div><strong>${esc(name(h))}</strong>${sub?`<span>${esc(sub)}</span>`:""}</article>`:"";
    const winnerVotes=Number(f.votes?.[f.winnerId]||0);
    const runnerVotes=Number(f.votes?.[f.runnerUpId]||0);
    tabContent.innerHTML=`<div class="tab-panel final-results-tab season-results-page">
      <section class="overall-results">
        <div class="overall-results-heading"><span>SEASON RESULTS</span><h2>BIG BROTHER 19</h2></div>
        <div class="overall-results-grid">
          ${summaryCard(winner,"WINNER",`${winnerVotes} Jury Votes`)}
          ${summaryCard(runner,"RUNNER UP",`${runnerVotes} Jury Votes`)}
          ${summaryCard(afp,"AMERICA'S FAVORITE PLAYER","")}
        </div>
      </section>
      <section class="final-placements-results">
        <h2>Final Placements</h2>
        ${finalPlacementsScreen(final,f,state)}
      </section>
    </div>`;
  }

  function renderAlliances(){
    const a=state.alliances||[];
    const relationshipNote=state.season.relationshipsCustomized?"Custom starting relationships are active.":"Starting relationships are randomized when you simulate.";
    tabContent.innerHTML=`<div class="tab-panel"><h2>Alliances & Relationships</h2><p class="muted-note">${relationshipNote}</p>${a.length?a.map(x=>`<div class="alliance-card"><div class="alliance-heading"><div><h3>${esc(x.name)}</h3><small>${esc(x.type|| (x.custom?"Custom":"Simulated"))}</small></div><span>${x.memberIds.length} members</span></div><div class="alliance-members">${x.memberIds.map(id=>{const h=byId(null,id);return playerCard(h)}).join("")}</div></div>`).join(""):"<p>No alliances have formed yet.</p>"}</div>`;
  }

  function weeklySummaryRows(){
    if(!history.length) return [];
    const summaries=[];
    const povIndexes=history.map((e,i)=>({e,i})).filter(x=>x.e.type==="pov-players");
    povIndexes.forEach(({i})=>{
      const povPick=history[i];
      let nomIndex=-1;
      for(let j=i-1;j>=0;j--){
        if(history[j].type==="nominations"){nomIndex=j;break;}
        if(history[j].type==="pov-players")break;
      }
      if(nomIndex<0)return;
      let evictionIndex=-1, vetoIndex=-1, vetoCeremonyIndex=-1;
      for(let j=i+1;j<history.length;j++){
        if(history[j].type==="pov-players")break;
        if(history[j].type==="veto")vetoIndex=j;
        if(history[j].type==="veto-ceremony")vetoCeremonyIndex=j;
        if(history[j].type==="eviction"){evictionIndex=j;break;}
      }
      if(evictionIndex<0)return;
      const segment=history.slice(nomIndex,evictionIndex+1);
      const findLast=type=>{for(let k=segment.length-1;k>=0;k--)if(segment[k].type===type)return segment[k];return null;};
      const findFirst=type=>segment.find(e=>e.type===type)||null;
      const noms=findFirst("nominations");
      const veto=findLast("veto");
      const ceremony=findLast("veto-ceremony");
      const eviction=history[evictionIndex];
      let hoh=null;
      for(let j=nomIndex-1;j>=0;j--){
        if(history[j].week!==noms.week)break;
        if(["hoh","hoh-de"].includes(history[j].type)){hoh=history[j];break;}
      }
      if(!hoh){
        for(let j=nomIndex-1;j>=0;j--){if(["hoh","hoh-de"].includes(history[j].type)){hoh=history[j];break;}}
      }
      const initialIds=noms?.data?.nomineeIds||[];
      const finalIds=ceremony?.data?.finalNomineeIds||ceremony?.data?.nomineeIds||eviction?.data?.nomineeIds||initialIds;
      const savedIds=initialIds.filter(id=>!finalIds.includes(id));
      const replacementIds=finalIds.filter(id=>!initialIds.includes(id));
      const wildcard=findLast("temptation-competition")||findLast("den-of-temptation")||null;
      const hohPlayer=hoh?byId(hoh.snapshot,hoh.data?.winnerId||hoh.winnerId):null;
      const wildcardPlayer=wildcard?byId(wildcard.snapshot,wildcard.data?.winnerId||wildcard.winnerId):null;
      const initialNames=initialIds.map(id=>byId(noms.snapshot,id)).filter(Boolean).map(name);
      const finalNames=finalIds.map(id=>byId((ceremony||eviction).snapshot,id)).filter(Boolean).map(name);
      const evicted=byId(eviction.snapshot,eviction.data?.evictedId||eviction.evictedId);
      const savedNames=savedIds.map(id=>byId((ceremony||eviction).snapshot,id)).filter(Boolean).map(name);
      const replacementNames=replacementIds.map(id=>byId((ceremony||eviction).snapshot,id)).filter(Boolean).map(name);
      const used=!!(ceremony?.data?.vetoUsed ?? ceremony?.vetoUsed);
      const voteA=Number(eviction?.data?.evictedVoteCount ?? eviction?.evictedVoteCount ?? NaN);
      const voteB=Number(eviction?.data?.stayVoteCount ?? eviction?.stayVoteCount ?? NaN);
      const tie=!!(eviction?.data?.tieBreakVoteId || eviction?.tieBreakVoteId);
      const cycleLabel=(noms.phase==="double-eviction"||povPick.phase==="double-eviction")?" — Double Eviction":"";
      summaries.push({
        week:noms.week,
        label:`Week ${noms.week}${cycleLabel}`,
        hoh:hohPlayer?name(hohPlayer):"—",
        wildcard:wildcardPlayer?name(wildcardPlayer):null,
        initial:initialNames.length?initialNames.join(" and "):"—",
        pov:veto?(()=>{const h=byId(veto.snapshot,veto.data?.winnerId||veto.winnerId);return h?name(h):"—";})():"—",
        used:used?`Yes${savedNames.length?` on ${savedNames.join(" and ")}`:""}`:"No",
        replacement:replacementNames.length?replacementNames.join(" and "):"—",
        final:finalNames.length?finalNames.join(" and "):"—",
        evicted:evicted?`${name(evicted)}${tie?" (Tie-Breaker Vote)":(Number.isFinite(voteA)&&Number.isFinite(voteB)?` (${voteA}-${voteB} Vote)`:"")}`:"—",
        sortWeek:Number(noms.week)||0,
        sortIndex:nomIndex
      });
    });
    return summaries.sort((a,b)=>a.sortIndex-b.sortIndex);
  }

  function renderWeeklySummary(){
    if(!resultsUnlocked()){
      tabContent.innerHTML=`<div class="tab-panel results-locked"><div class="results-lock-icon">🔒</div><h2>Weekly Summary Locked</h2><p>The complete week-by-week season summary will be revealed after you reach the final winner reveal.</p></div>`;
      return;
    }
    const rows=weeklySummaryRows();
    const cards=rows.map(r=>`<article class="weekly-summary-card"><h3>${esc(r.label)}</h3><div class="weekly-summary-rows"><div><strong>HoH Winner:</strong><span>${esc(r.hoh)}</span></div>${r.wildcard?`<div><strong>Special Competition Winner:</strong><span>${esc(r.wildcard)}</span></div>`:""}<div><strong>Initial Nominees:</strong><span>${esc(r.initial)}</span></div><div><strong>PoV Winner:</strong><span>${esc(r.pov)}</span></div><div><strong>Veto Used:</strong><span>${esc(r.used)}</span></div><div><strong>Replacement:</strong><span>${esc(r.replacement)}</span></div><div><strong>Final Nominees:</strong><span>${esc(r.final)}</span></div><div><strong>Evicted:</strong><span>${esc(r.evicted)}</span></div></div></article>`).join("");
    tabContent.innerHTML=`<div class="tab-panel weekly-summary-panel"><h2>Weekly Summary</h2><p class="muted-note">A BrantSteele-style recap of every eviction cycle in the completed season.</p><div class="weekly-summary-list">${cards||"<p>No completed eviction weeks found.</p>"}</div></div>`;
  }

  function renderTab(){
    const resultsMode=activeTab==="stats";
    seasonView.classList.toggle("season-results-mode",resultsMode);
    if(activeTab==="stats")renderStats(); else if(activeTab==="weekly-summary")renderWeeklySummary(); else if(activeTab==="alliances")renderAlliances(); else if(activeTab==="story")renderStory(); else {tabContent.innerHTML="";tabContent.classList.add("hidden");return;} tabContent.classList.remove("hidden");
  }
  function updateSeasonUI(){
    const complete=resultsUnlocked();
    seasonHeading.textContent=state.season.name||"Big Brother 19";
    seasonStatusLine.textContent=complete?"SEASON COMPLETE":pointer<0?"READY":`${weekLabel(history[pointer]?.week)} · ${history[pointer]?.title||""}`;
    previousBtn.disabled=pointer<0; nextBtn.disabled=pointer>=history.length-1; revealWeekBtn.disabled=pointer<0||pointer>=history.length-1; revealSeasonBtn.disabled=pointer>=history.length-1;
    renderEvent(pointer);renderTimeline();renderMemory(history[pointer]?.snapshot||null);renderTab();
  }
  function revealTo(i){pointer=Math.max(-1,Math.min(i,history.length-1));localStorage.setItem(REVEAL_KEY,String(pointer));updateSeasonUI();}
  function next(){if(pointer<history.length-1)revealTo(pointer+1)}
  function previous(){if(pointer>=0)revealTo(pointer-1)}
  function revealWeek(){if(pointer<0)return;const w=history[pointer].week;let i=pointer;while(i+1<history.length&&history[i+1].week===w)i++;revealTo(i)}

  function startSeason(){
    const missing=state.houseguests.filter(h=>!h.firstName.trim()||!h.lastName.trim());
    if(missing.length){toastMsg("Every houseguest needs a first and last name.");return;}
        syncLiveFeedSetupToState();
    const cast=JSON.parse(JSON.stringify(state));
    state=GameState.createInitialState(BB19_CONFIG);
    state.season={...state.season,...cast.season,liveFeedProfile:{...state.season.liveFeedProfile,...(cast.season?.liveFeedProfile||{})}};state.houseguests=cast.houseguests.map(h=>({...h,displayName:String(h.displayName||h.firstName||"").trim()||h.firstName||"",ratings:{general:50,physical:50,mental:50,social:50,strategic:50,...(h.ratings||{})}}));state.teams=[];state.relationships=cast.relationships;state.alliances=cast.alliances||[];state.settings=cast.settings||{mode:'sim',seed:'',influence:true};state.storySetup=cast.storySetup||{deals:[]};if(state.settings.mode==='story')state.season.liveFeedsEnabled=true;
    SeasonEngine.simulateSeason(state,BB19_CONFIG);
    history=state.history||[];pointer=-1;localStorage.setItem(REVEAL_KEY,"-1");
    setupView.classList.add("hidden");seasonView.classList.remove("hidden");updateSeasonUI();
  }
  function resetSetup(){setupView.classList.remove("hidden");seasonView.classList.add("hidden");activeTab="event";}

  function ratingControl(h,k){return `<label><span class="rating-label"><span>${esc(k)}</span><b>${h.ratings[k]}</b></span><input type="range" min="0" max="100" value="${h.ratings[k]}" data-id="${h.id}" data-rating="${k}"></label>`;}
  function renderCast(){
    castGrid.innerHTML=state.houseguests.map(h=>`<article class="cast-card ${h.slot===17?'garden-entrant-card':''}"><div class="setup-portrait">${portrait(h,"setup-img")}</div><div class="cast-body"><div class="cast-number">HOUSEGUEST ${String(h.slot).padStart(2,"0")} ${h.slot===17?'· GARDEN OF TEMPTATION ENTRANT':''}</div><div class="cast-name">${esc(name(h))}</div><label>First Name<input data-id="${h.id}" data-field="firstName" value="${esc(h.firstName)}"></label><label>Last Name<input data-id="${h.id}" data-field="lastName" value="${esc(h.lastName)}"></label><label>Display Name<input data-id="${h.id}" data-field="displayName" value="${esc(h.displayName||h.firstName||"")}" placeholder="First name or nickname"></label><label>Gender<select data-id="${h.id}" data-field="gender"><option value="" ${!h.gender?"selected":""}>Not specified</option><option value="male" ${h.gender==="male"?"selected":""}>Male</option><option value="female" ${h.gender==="female"?"selected":""}>Female</option></select></label><label>Portrait URL<input data-id="${h.id}" data-field="portraitUrl" value="${esc(h.portraitUrl)}" placeholder="https://..."></label><div class="portrait-tools"><label class="upload-portrait">Upload Picture<input type="file" accept="image/*" data-id="${h.id}" data-portrait-upload></label>${h.portraitUrl?`<button type="button" class="clear-portrait" data-clear-portrait="${h.id}">Remove Picture</button>`:""}</div><small class="portrait-help">Use a URL or upload a JPG, PNG, WEBP, or GIF. Uploaded pictures are saved with the cast.</small><div class="rating-grid">${BB19_CONFIG.ratingKeys.map(k=>ratingControl(h,k)).join("")}</div></div></article>`).join("");
  }
  function renderTeams(){if(teamsGrid)teamsGrid.innerHTML="";}
  function teamOptions(){return state.houseguests.map(h=>`<option value="${h.id}">${esc(displayName(h))}</option>`).join("");}

  function ensureRelationship(a,b){
    if(!state.relationships[a])state.relationships[a]={};
    if(!state.relationships[a][b])state.relationships[a][b]=GameState.emptyRelationships();
    if(!state.relationships[a][b].type)state.relationships[a][b].type="Unspecified";
    return state.relationships[a][b];
  }
  function renderRelationships(){
    if(!relationshipsGrid)return;
    const ids=state.houseguests.map(h=>h.id);
    if(ids.length<2){relationshipsGrid.innerHTML="<p>Add at least two houseguests.</p>";return;}
    const currentA=relationshipsGrid.dataset.a&&ids.includes(relationshipsGrid.dataset.a)?relationshipsGrid.dataset.a:ids[0];
    const currentB=relationshipsGrid.dataset.b&&ids.includes(relationshipsGrid.dataset.b)&&relationshipsGrid.dataset.b!==currentA?relationshipsGrid.dataset.b:(ids[1]===currentA?ids[0]:ids[1]);
    relationshipsGrid.dataset.a=currentA;relationshipsGrid.dataset.b=currentB;
    const r=ensureRelationship(currentA,currentB);
    const typeOptions=REL_TYPES.map(t=>`<option value="${esc(t)}" ${r.type===t?"selected":""}>${esc(t)}</option>`).join("");
    const a=byId(null,currentA),b=byId(null,currentB);
    relationshipsGrid.innerHTML=`<div class="relationship-editor"><div class="relationship-pair-preview"><div class="relationship-person">${portrait(a,"relationship-portrait")}<strong>${esc(name(a))}</strong></div><div class="relationship-connector">↔</div><div class="relationship-person">${portrait(b,"relationship-portrait")}<strong>${esc(name(b))}</strong></div></div><div class="relationship-selects"><label>Houseguest A<select data-rel-a>${teamOptions()}</select></label><label>Houseguest B<select data-rel-b>${teamOptions()}</select></label></div><label class="relationship-type-field">Relationship Type<select data-rel-type>${typeOptions}</select></label><label class="relationship-check"><input type="checkbox" data-rel-both checked> Apply values to both directions</label><div class="relationship-sliders">${REL_KEYS.map(k=>`<label><span>${REL_LABELS[k]} <b data-rel-value="${k}">${r[k]}</b></span><input type="range" min="0" max="100" value="${r[k]}" data-rel-key="${k}"></label>`).join("")}</div><p class="relationship-help">Choose a relationship type such as Showmance, Bromance, Best Friends or Rivalry, then fine-tune the six relationship ratings. The type is saved with the relationship and can influence how the relationship is presented.</p></div>`;
    const aSel=relationshipsGrid.querySelector('[data-rel-a]'),bSel=relationshipsGrid.querySelector('[data-rel-b]');
    aSel.value=currentA;bSel.value=currentB;
    if(state.settings?.mode==="story"){relationshipsGrid.insertAdjacentHTML("beforeend",`<label class="rel-note">Shared history (Story Mode uses this in the ledger and narration)<textarea data-rel-note placeholder="e.g. They were roommates for two years and had a falling out over money.">${esc(r.note||"")}</textarea></label>`);}
  }
  function setRelationshipType(a,b,type,both){
    const r=ensureRelationship(a,b);r.type=type;
    const pre=REL_PRESETS[type];
    const applyPre=x=>{if(!pre)return;Object.entries(pre).forEach(([k,v])=>{x[k]=(k==='rivalry'||(type==='Rivalry'&&k==='friendship'))?Math.max(Number(x[k])||0,v):Math.max(Number(x[k])||0,v);});};
    applyPre(r);
    if(both){const rr=ensureRelationship(b,a);rr.type=type;applyPre(rr);}
    state.season.relationshipsCustomized=true;
  }
  function setRelationshipPair(a,b,key,value,both){
    const r=ensureRelationship(a,b);r[key]=Number(value);
    if(both){const rr=ensureRelationship(b,a);rr[key]=Number(value);}
    state.season.relationshipsCustomized=true;
  }
  function renderAlliancesSetup(){
    if(!allianceSetup)return;
    const alliances=state.alliances||[];
    const memberPicker=state.houseguests.map(h=>`<label class="member-picker-card"><input type="checkbox" data-new-alliance-member="${h.id}"><span class="member-picker-portrait">${portrait(h,"alliance-picker-portrait")}</span><span>${esc(displayName(h))}</span></label>` ).join("");
    const typeOptions=ALLIANCE_TYPES.map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join("");
    const customCards=alliances.filter(a=>a.custom).map(a=>{
      const members=a.memberIds.map(id=>{const h=byId(null,id);return h?`<div class="setup-alliance-member">${portrait(h,"alliance-mini-portrait")}<span>${esc(displayName(h))}</span></div>`:""}).join("");
      return `<div class="setup-alliance"><div><strong>${esc(a.name)}</strong><small>${esc(a.type||"Custom")} · ${a.memberIds.length} members</small></div><div class="setup-alliance-members">${members}</div><div class="alliance-extras"><label>Strength <select data-alliance-strength="${a.id}">${[1,2,3,4,5].map(n=>`<option value="${n}" ${(Number(a.strength)||3)===n?"selected":""}>${n}</option>`).join("")}</select></label><label><input type="checkbox" data-alliance-secret="${a.id}" ${a.secret?"checked":""}> Secret</label></div><button type="button" data-remove-alliance="${a.id}" class="danger-link">Remove</button></div>`;
    }).join("");
    allianceSetup.innerHTML=`<div class="alliance-create"><label>Alliance Name<input id="newAllianceName" placeholder="e.g. The Cookout"></label><label>Alliance Type<select id="newAllianceType">${typeOptions}</select></label><div class="member-picker">${memberPicker}</div><button id="addAllianceBtn" class="primary">+ Create Alliance</button></div><div class="custom-alliance-list">${customCards||"<p class=\"muted-note\">No custom alliances yet. Simulated alliances may still form during the season.</p>"}</div>`;
    $("addAllianceBtn")?.addEventListener("click",()=>{
      const allianceName=$("newAllianceName").value.trim();
      const allianceType=$("newAllianceType").value;
      const memberIds=[...allianceSetup.querySelectorAll('[data-new-alliance-member]:checked')].map(x=>x.dataset.newAllianceMember);
      if(!allianceName){toastMsg("Enter an alliance name.");return;}
      if(memberIds.length<2){toastMsg("Choose at least two members.");return;}
      const id=`custom-alliance-${Date.now()}`;
      const a={id,name:allianceName,type:allianceType,memberIds,formedWeek:0,active:true,custom:true};
      state.alliances.push(a);
      memberIds.forEach(id=>{const h=byId(null,id);if(h&&!h.allianceIds.includes(a.id))h.allianceIds.push(a.id);});
      renderAlliancesSetup();toastMsg(`${allianceName} created.`);
    });
    allianceSetup.querySelectorAll('[data-alliance-strength]').forEach(el=>el.addEventListener("change",()=>{const a=state.alliances.find(x=>x.id===el.dataset.allianceStrength);if(a)a.strength=Number(el.value);}));
    allianceSetup.querySelectorAll('[data-alliance-secret]').forEach(el=>el.addEventListener("change",()=>{const a=state.alliances.find(x=>x.id===el.dataset.allianceSecret);if(a)a.secret=el.checked;}));
    allianceSetup.querySelectorAll('[data-remove-alliance]').forEach(btn=>btn.addEventListener("click",()=>{
      const id=btn.dataset.removeAlliance;state.alliances=state.alliances.filter(a=>a.id!==id);state.houseguests.forEach(h=>h.allianceIds=h.allianceIds.filter(x=>x!==id));renderAlliancesSetup();
    }));
  }
  function ensureFeedSettings(){
    state.season=state.season||{};
    if(typeof state.season.liveFeedsEnabled!=="boolean")state.season.liveFeedsEnabled=true;
    state.season.liveFeedProfile={backstories:"",priorRelationships:"",personalities:"",conflictsAndRomance:"",recurringTopics:"",feedInstructions:"",...(state.season.liveFeedProfile||{})};
  }
  function renderLiveFeedSetup(){
    ensureFeedSettings();
    if(liveFeedsToggle){liveFeedsToggle.textContent=`Live Feeds: ${state.season.liveFeedsEnabled?"ON":"OFF"}`;liveFeedsToggle.classList.toggle("off",!state.season.liveFeedsEnabled);liveFeedsToggle.setAttribute("aria-pressed",String(state.season.liveFeedsEnabled));}
    liveFeedPromptPanel?.classList.toggle("hidden",!state.season.liveFeedsEnabled);
    const p=state.season.liveFeedProfile;
    [["feedBackstories","backstories"],["feedPriorRelationships","priorRelationships"],["feedPersonalities","personalities"],["feedConflictsAndRomance","conflictsAndRomance"],["feedRecurringTopics","recurringTopics"],["feedInstructions","feedInstructions"]].forEach(([id,key])=>{const el=$(id);if(el&&document.activeElement!==el)el.value=p[key]||"";});
  }
  function syncLiveFeedSetupToState(){
    ensureFeedSettings();
    [["feedBackstories","backstories"],["feedPriorRelationships","priorRelationships"],["feedPersonalities","personalities"],["feedConflictsAndRomance","conflictsAndRomance"],["feedRecurringTopics","recurringTopics"],["feedInstructions","feedInstructions"]].forEach(([id,key])=>{const el=$(id);if(el)state.season.liveFeedProfile[key]=el.value;});
  }

  // ---------- Game mode / story setup ----------
  const DEAL_TYPES=[["safety","Safety deal (won't nominate each other)"],["vote","Voting deal (vote together)"],["final2","Final 2 deal"],["veto","Veto deal (use it on each other)"],["target","Shared target"],["info","Information swap"]];
  const REL_PRESETS={"Best Friends":{friendship:85,trust:80,loyalty:75},"Close Friends":{friendship:72,trust:65},"Showmance":{friendship:70,attraction:75,loyalty:65},"Bromance":{friendship:75,loyalty:70},"Allies":{trust:68,loyalty:62},"Rivalry":{rivalry:65},"Frenemies":{rivalry:35,friendship:52},"Family":{loyalty:85,trust:75,friendship:70},"Mentor / Mentee":{respect:80,trust:62},"Secret Pair":{trust:80,loyalty:75,friendship:68}};
  function ensureStory(){
    state.settings={mode:"sim",seed:"",influence:true,...(state.settings||{})};
    state.storySetup=state.storySetup||{deals:[]};
    state.storySetup.deals=state.storySetup.deals||[];
  }
  function dealPicker(id){return `<select id="${id}">${state.houseguests.map(h=>`<option value="${h.id}">${esc(displayName(h))}</option>`).join("")}</select>`;}
  function renderModePanel(){
    ensureStory();
    const panel=$("modePanel");if(!panel)return;
    const story=state.settings.mode==="story";
    panel.querySelectorAll('input[name="gameMode"]').forEach(r=>r.checked=r.value===state.settings.mode);
    $("seedInput").value=state.settings.seed||"";
    $("influenceToggle").checked=state.settings.influence!==false;
    $("influenceToggle").disabled=!story;
    $("modeHelp").textContent=story?"Story Mode keeps a ledger of promises, grudges and favors. The narrator weaves them into the live feeds, and with influence on they nudge decisions by a small, capped amount.":"Simulator Mode runs the season from ratings, relationships and the Big Brother rules only.";
    const box=$("storySetupBox");box.classList.toggle("hidden",!story);
    if(!story){box.innerHTML="";return;}
    const rows=state.storySetup.deals.map((d,i)=>{const a=byId(null,d.aId),b=byId(null,d.bId);return `<div class="deal-row"><div><strong>${esc(displayName(a))} ↔ ${esc(displayName(b))}</strong><small>${esc((DEAL_TYPES.find(x=>x[0]===d.type)||[])[1]||d.type)} · from week ${d.fromWeek||1}${d.secret?" · secret":""}${d.note?` · ${esc(d.note)}`:""}</small></div><button type="button" class="danger-link" data-remove-deal="${i}">Remove</button></div>`;}).join("");
    box.innerHTML=`<h3>Starting deals</h3><p class="muted-note">Deals start the game as active promises. Breaking one creates a lasting grudge; keeping one builds trust. Secret deals are known only to the two people involved.</p>
      <div class="deal-form"><label>Person A${dealPicker("dealA")}</label><label>Person B${dealPicker("dealB")}</label><label>Type<select id="dealType">${DEAL_TYPES.map(x=>`<option value="${x[0]}">${esc(x[1])}</option>`).join("")}</select></label><label>From week<input id="dealWeek" type="number" min="1" max="13" value="1"></label><label>Note<input id="dealNote" placeholder="optional"></label><label class="mode-check"><input type="checkbox" id="dealSecret"> Secret</label><button type="button" id="addDealBtn" class="primary">+ Add deal</button></div>${rows}`;
    const second=$("dealB");if(second&&second.options.length>1)second.selectedIndex=1;
  }
  function wireModePanel(){
    const panel=$("modePanel");if(!panel)return;
    panel.addEventListener("change",e=>{
      ensureStory();
      if(e.target.name==="gameMode"){state.settings.mode=e.target.value;if(e.target.value==="story")ensureFeedSettings(),state.season.liveFeedsEnabled=true;renderModePanel();renderLiveFeedSetup();renderRelationships();}
      else if(e.target.id==="influenceToggle")state.settings.influence=e.target.checked;
    });
    panel.addEventListener("input",e=>{if(e.target.id==="seedInput"){ensureStory();state.settings.seed=e.target.value;}});
    panel.addEventListener("click",e=>{
      ensureStory();
      if(e.target.id==="addDealBtn"){
        const a=$("dealA").value,b=$("dealB").value;
        if(a===b){toastMsg("Pick two different houseguests.");return;}
        state.storySetup.deals.push({id:`setup-deal-${Date.now()}`,type:$("dealType").value,aId:a,bId:b,secret:$("dealSecret").checked,fromWeek:Number($("dealWeek").value)||1,note:$("dealNote").value.trim()});
        renderModePanel();
      }
      const rm=e.target.closest("[data-remove-deal]");
      if(rm){state.storySetup.deals.splice(Number(rm.dataset.removeDeal),1);renderModePanel();}
    });
  }
  function renderStory(){
    const st=state.story,mode=state.settings?.mode||"sim";
    if(mode!=="story"||!st){tabContent.innerHTML=`<div class="tab-panel story-tab"><h2>Story</h2><p class="muted-note">This season ran in Simulator Mode, which builds no story ledger. Switch to Story Mode in setup to track promises, grudges and favors.</p></div>`;return;}
    const nm=id=>esc(displayName(byId(null,id)));
    const deals=st.deals.map(d=>`<li>${nm(d.aId)} ↔ ${nm(d.bId)} — ${esc(StoryLedger.DEAL_LABEL[d.type]||d.type)} <span class="pill">${esc(d.status)}</span>${d.secret?'<span class="pill">secret</span>':""}</li>`).join("");
    const threads=st.threads.filter(t=>t.status==="open").sort((a,b)=>b.weight-a.weight).slice(0,14).map(t=>`<li>${nm(t.aId)} → ${nm(t.bId)}: ${esc(t.kind)} <span class="pill">weight ${t.weight}</span></li>`).join("");
    const facts=st.facts.slice(-40).map(f=>`<li>${f.week===0?"Start":`Week ${esc(f.week)}`}: ${esc(f.text)}${f.visibility==="private"?' <span class="pill">private</span>':""}</li>`).join("");
    const sum=StoryLedger.summary(state);
    tabContent.innerHTML=`<div class="tab-panel story-tab"><h2>Story Ledger</h2><p class="muted-note">Seed: <strong>${esc(state.seedUsed||"")}</strong> · Story influence: <strong>${state.settings.influence!==false?`on (capped at ±${StoryLedger.CAP})`:"off"}</strong> · ${sum.facts} facts, ${sum.threads} open threads, ${sum.deals} starting deals (${sum.kept} kept, ${sum.broken} broken)</p>${state.storyNarration?`<p class="muted-note">${state.storyNarration.entries} story entries were added to the live feeds.${state.storyNarration.aiRewritten?` ${state.storyNarration.aiRewritten} were reworded by the AI narrator.`:""}</p>`:""}
      <details class="feed-context"><summary>Optional AI narrator (off by default)</summary><p class="muted-note">Sends each story entry to an endpoint you provide, which must accept POST {prompt,max_tokens} and return {text}. It only rewords text after the season is finished; outcomes never change. Anything that drops a name or adds length is rejected and the offline text stays. Your endpoint and token are not saved.</p><div class="deal-form"><label>Endpoint URL<input id="aiEndpoint" placeholder="https://..."></label><label>Bearer token (optional)<input id="aiToken" type="password"></label><button type="button" id="aiRunBtn">Reword story entries</button></div><p id="aiStatus" class="muted-note"></p></details><h3>Deals</h3>${deals?`<ul>${deals}</ul>`:"<p class='muted-note'>No starting deals.</p>"}<h3>Strongest open threads</h3>${threads?`<ul>${threads}</ul>`:"<p class='muted-note'>None yet.</p>"}<h3>Recent facts</h3><ul>${facts}</ul></div>`;
    $("aiRunBtn")?.addEventListener("click",async()=>{const status=$("aiStatus");try{status.textContent="Working…";const r=await Narrator.rewrite(state,{endpoint:$("aiEndpoint").value,token:$("aiToken").value,onProgress:(d,n)=>{status.textContent=`Rewording ${d}/${n}…`;}});status.textContent=`Done: ${r.ok} reworded, ${r.fail} kept as written.`;history=state.history;renderEvent(pointer);}catch(err){status.textContent="AI narrator unavailable: "+err.message+". Offline narration is unchanged.";}});
  }
  function refreshSetup(){renderModePanel();renderCast();renderTeams();renderRelationships();renderAlliancesSetup();renderLiveFeedSetup();validate();$("seasonName").value=state.season.name;$("themeUrl").value=state.season.themeUrl||"";$("logoUrl").value=state.season.logoUrl||"";}
  function validate(){const ok=state.houseguests.every(h=>h.firstName.trim()&&h.lastName.trim());validity.textContent=ok?"Cast ready":"Names required";validity.classList.toggle("invalid",!ok);}
  function assignDemoTeams(){}
  function loadDemo(){state=GameState.createInitialState(BB19_CONFIG);state.season.name="Big Brother 19 — Custom Demo";state.houseguests.forEach((h,i)=>{[h.firstName,h.lastName]=demoNames[i];h.displayName=h.firstName;h.ratings.general=45+(i*7)%45;h.ratings.physical=40+(i*11)%55;h.ratings.mental=42+(i*13)%53;h.ratings.social=45+(i*9)%50;h.ratings.strategic=40+(i*17)%58;});assignDemoTeams();refreshSetup();toastMsg("Demo cast loaded.");}
  function refreshSetupPortrait(h){const card=castGrid.querySelector(`.cast-card input[data-id="${h.id}"]`)?.closest('.cast-card');const box=card?.querySelector('.setup-portrait');if(box)box.innerHTML=portrait(h,"setup-img");const tools=card?.querySelector('.portrait-tools');if(tools)tools.innerHTML=`${h.portraitUrl?`<button type="button" class="clear-portrait" data-clear-portrait="${h.id}">Remove Picture</button>`:""}`;}
  function handleCastEdit(e){
    const el=e.target;
    const h=state.houseguests.find(x=>x.id===el.dataset.id);
    if(!h)return;
    if(el.dataset.field) { h[el.dataset.field]=el.value; if(el.dataset.field==="displayName" && !String(h.displayName||"").trim()) h.displayName=h.firstName||""; }
    if(el.dataset.rating){
      if(!h.ratings) h.ratings={general:50,physical:50,mental:50,social:50,strategic:50};
      h.ratings[el.dataset.rating]=Math.max(0,Math.min(100,Number(el.value)));
      const label=el.closest("label")?.querySelector(".rating-label b");
      if(label) label.textContent=String(h.ratings[el.dataset.rating]);
    }
    if(el.dataset.field==="portraitUrl") refreshSetupPortrait(h);
    if(el.dataset.field==="firstName"||el.dataset.field==="lastName"||el.dataset.field==="displayName"){
      const n=el.closest(".cast-card")?.querySelector(".cast-name"); if(n)n.textContent=name(h);
    }
    validate();
  }
  castGrid.addEventListener("input",handleCastEdit);
  castGrid.addEventListener("change",handleCastEdit);
  castGrid.addEventListener("change",async e=>{const el=e.target;if(!el.matches('[data-portrait-upload]'))return;const h=state.houseguests.find(x=>x.id===el.dataset.id);const file=el.files?.[0];if(!h||!file)return;if(!file.type.startsWith("image/")){toastMsg("Please choose an image file.");el.value="";return;}try{h.portraitUrl=await imageFileToDataUrl(file,640,0.82);refreshSetup();toastMsg(`${name(h)} picture uploaded.`);}catch(err){console.error(err);toastMsg("Could not read that picture.");}el.value="";});
  castGrid.addEventListener("click",e=>{const b=e.target.closest('[data-clear-portrait]');if(!b)return;const h=state.houseguests.find(x=>x.id===b.dataset.clearPortrait);if(!h)return;h.portraitUrl="";refreshSetup();toastMsg("Picture removed.");});
  function imageFileToDataUrl(file,maxSize=640,quality=0.82){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(reader.error||new Error("File read failed"));reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error("Image decode failed"));img.onload=()=>{const scale=Math.min(1,maxSize/Math.max(img.naturalWidth,img.naturalHeight));const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL("image/jpeg",quality));};img.src=reader.result;};reader.readAsDataURL(file);});}

  relationshipsGrid?.addEventListener("change",e=>{
    const aSel=relationshipsGrid.querySelector('[data-rel-a]'),bSel=relationshipsGrid.querySelector('[data-rel-b]');
    if(e.target.matches('[data-rel-a],[data-rel-b]')){if(aSel.value===bSel.value){toastMsg("Choose two different houseguests.");return;}relationshipsGrid.dataset.a=aSel.value;relationshipsGrid.dataset.b=bSel.value;renderRelationships();return;}
    if(e.target.matches('[data-rel-type]')){const both=relationshipsGrid.querySelector('[data-rel-both]')?.checked;setRelationshipType(aSel.value,bSel.value,e.target.value,both);renderRelationships();return;}
  });
  relationshipsGrid?.addEventListener("input",e=>{
    if(!e.target.matches('[data-rel-key]'))return;const a=relationshipsGrid.dataset.a,b=relationshipsGrid.dataset.b,both=relationshipsGrid.querySelector('[data-rel-both]')?.checked;setRelationshipPair(a,b,e.target.dataset.relKey,e.target.value,both);const out=relationshipsGrid.querySelector(`[data-rel-value="${e.target.dataset.relKey}"]`);if(out)out.textContent=e.target.value;
  });

  $("seasonName").addEventListener("input",e=>state.season.name=e.target.value);$("themeUrl").addEventListener("input",e=>state.season.themeUrl=e.target.value);$("logoUrl").addEventListener("input",e=>state.season.logoUrl=e.target.value);
  liveFeedsToggle?.addEventListener("click",()=>{ensureFeedSettings();state.season.liveFeedsEnabled=!state.season.liveFeedsEnabled;renderLiveFeedSetup();toastMsg(state.season.liveFeedsEnabled?"Detailed live feeds enabled.":"Live feeds disabled for this season.");});
  ["feedBackstories","feedPriorRelationships","feedPersonalities","feedConflictsAndRomance","feedRecurringTopics","feedInstructions"].forEach(id=>$(id)?.addEventListener("input",syncLiveFeedSetupToState));
  $("loadDemoBtn").onclick=loadDemo;$("resetBtn").onclick=()=>{if(confirm("Reset the entire cast?")){state=GameState.createInitialState(BB19_CONFIG);refreshSetup();}};
  $("saveBtn").onclick=()=>{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));toastMsg("Cast, relationships and alliances saved.");};
  $("exportBtn").onclick=()=>{const b=new Blob([JSON.stringify(state,null,2)],{type:"application/json"}),a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="bb19-custom-season.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
  $("importInput").onchange=async e=>{try{const x=JSON.parse(await e.target.files[0].text());if(!x.houseguests||x.houseguests.length!==17)throw Error("Invalid 17-player cast");x.relationships=x.relationships||{};Object.values(x.relationships).forEach(row=>Object.values(row||{}).forEach(r=>{if(r&&!r.type)r.type="Unspecified";}));x.alliances=(x.alliances||[]).map(a=>({...a,type:a.type||"Custom"}));x.season=x.season||{};if(typeof x.season.liveFeedsEnabled!=="boolean")x.season.liveFeedsEnabled=true;x.season.liveFeedProfile={backstories:"",priorRelationships:"",personalities:"",conflictsAndRomance:"",recurringTopics:"",feedInstructions:"",...(x.season.liveFeedProfile||{})};x.houseguests.forEach(h=>{h.displayName=String(h.displayName||h.firstName||"").trim()||h.firstName||"";});state=x;refreshSetup();toastMsg("Season imported.");}catch(err){alert("Import failed: "+err.message)}e.target.value="";};
  $("simulateBtn").onclick=startSeason;$("resimulateBtn").onclick=startSeason;$("backToSetupBtn").onclick=resetSetup;
  previousBtn.onclick=previous;nextBtn.onclick=next;revealWeekBtn.onclick=revealWeek;revealSeasonBtn.onclick=()=>revealTo(history.length-1);
  timeline.addEventListener("click",e=>{const b=e.target.closest("button[data-index]");if(!b)return;const i=Number(b.dataset.index);if(i<=pointer+1)revealTo(i);});
  document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab;document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));renderTab();});

  function resume(){try{
    let raw=localStorage.getItem(STORAGE_KEY);
    if(!raw){ for(const key of LEGACY_STORAGE_KEYS){ raw=localStorage.getItem(key); if(raw) break; } }
    if(!raw)return;
    const x=JSON.parse(raw); if(!x.houseguests)return;
    x.houseguests.forEach(h=>{h.displayName=String(h.displayName||h.firstName||"").trim()||h.firstName||"";}); state=x; state.intendedTarget=state.intendedTarget||null; state.targetHistory=state.targetHistory||[]; state.backdoorTargetId=state.backdoorTargetId||null;
    history=state.history||[];
    const saved=Number(localStorage.getItem(REVEAL_KEY));
    if(history.length){pointer=Number.isFinite(saved)?saved:-1;setupView.classList.add("hidden");seasonView.classList.remove("hidden");updateSeasonUI();}
  }catch(e){console.warn(e)}}
  relationshipsGrid?.addEventListener("input",e=>{if(!e.target.matches("[data-rel-note]"))return;const a=relationshipsGrid.dataset.a,b=relationshipsGrid.dataset.b;const v=e.target.value.trim();ensureRelationship(a,b).note=v;ensureRelationship(b,a).note=v;state.season.relationshipsCustomized=true;});
  wireModePanel();refreshSetup();resume();
})();
