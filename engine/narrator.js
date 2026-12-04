/*
 * BIG BROTHER 19 — OFFLINE NARRATOR (Story Mode)
 *
 * After the season has been simulated this module follows each week's REAL game
 * (HOH, nominations, Power of Veto, veto decision, replacement, votes, evictions)
 * plus the story ledger (deals, grudges, favors, backstory) and writes small,
 * private, phase-correct scenes into the daily live-feed pages:
 *
 *   Friday night  - nominees and the HOH react to the ceremony
 *   Sat - Mon     - campaigning, veto lobbying, deliberation (veto still undecided)
 *   Mon - Wed     - fallout from what REALLY happened at the ceremony
 *   Wed - Thu     - vote declarations and vote counts
 *
 * Rules: scenes are 2-3 people; nobody who has left the house appears; talk about
 * the veto or a backdoor only happens before the ceremony, talk about the
 * replacement only happens when there really was one; speakers only know what
 * they could know. It never draws from Math.random (own seeded RNG) so it can
 * never change the game. It also writes the spoiler-safe "Story" chapters.
 *
 * An optional AI adapter (off by default) can reword the entries afterwards.
 */
(function(){
  const DAYS=['Thursday','Friday','Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday-pre-eviction'];
  const T=(h,m)=>h*60+(m||0);
  let adapter=null;

  const LOC={ 'Bedroom':'in the bedroom','Bathroom':'in the bathroom','Storage Room':'in the storage room','Backyard — Patio':'on the patio','Kitchen':'in the kitchen','HOH Room':'in the HOH room','Living Room':'in the living room','Backyard — Hammock':'in the backyard hammock','Backyard — Lounge chairs':'on the backyard lounge chairs'};
  const PRIVATE=['Bedroom','Bathroom','Storage Room','Backyard — Patio','Backyard — Hammock'];
  const ANY=['Kitchen','Bedroom','Backyard — Patio','Living Room','Backyard — Lounge chairs'];

  const hgOf=(s,id)=>s.houseguests.find(h=>h.id===id);
  const nm=(s,id)=>{const h=hgOf(s,id);return h?(h.displayName||h.firstName):'Someone';};
  // object / possessive pronouns only, so verbs never need to agree
  function pr(s,id){const h0=hgOf(s,id)||s.houseguests.find(h=>(h.displayName||h.firstName)===id)||{};const g=String(h0.gender||'').toLowerCase();
    if(g.startsWith('m'))return {he:'he',him:'him',his:'his',self:'himself',hes:"he's"};
    if(g.startsWith('f')||g==='w')return {he:'she',him:'her',his:'her',self:'herself',hes:"she's"};
    return {he:'they',him:'them',his:'their',self:'themselves',hes:"they're"};}
  const timeLabel=minute=>{const h=Math.floor(minute/60)%24,m=minute%60,ap=h>=12?'PM':'AM',hr=h%12||12;return `${hr}:${String(m).padStart(2,'0')} ${ap} BBT`;};
  function rngFor(seed){const SE=window.SeasonEngine;return SE.mulberry32(SE.hashSeed(String(seed)+':narrator'));}

  // ---------------- game context per week (first cycle of each week) ----------------
  function weekContexts(s){
    const C={};
    s.history.forEach((e,i)=>{
      if(typeof e.week!=='number')return;
      const c=C[e.week]=C[e.week]||{week:e.week};
      const once=(k)=>c[k]===undefined;
      if(e.type==='hoh'&&once('hoh'))c.hoh=e.winnerId;
      if(e.type==='nominations'&&once('noms')){c.noms=e.nomineeIds||[];c.hohNoms=e.hohNomineeIds||e.nomineeIds||[];c.backdoorId=e.backdoorPlanActive?e.backdoorTargetId:null;c.intended=e.intendedTarget||null;c.third=e.thirdNomineeId||null;}
      if(e.type==='pov'&&once('pov')){c.pov=e.winnerId;c.povPlayers=e.participants||[];}
      if(e.type==='veto-ceremony'&&once('veto')){c.veto={used:!!e.vetoUsed,saved:e.savedId||null,repl:e.replacementId||null,winner:e.winnerId};}
      if(e.type==='eviction'&&once('ev')&&e.week===c.week&&e.votes){c.ev={out:e.evictedId,noms:e.nomineeIds||[],votes:e.votes||[]};}
    });
    return C;
  }
  function finalNoms(c){
    if(c.ev)return c.ev.noms;
    return c.noms||[];
  }

  function aliveAt(s,recIndex,cache){
    if(cache.has(recIndex))return cache.get(recIndex);
    const gone=new Set();
    for(let i=0;i<recIndex;i++){const e=s.history[i];
      if(e.type==='eviction'&&e.evictedId)gone.add(e.evictedId);
      if(e.type==='swap'&&e.evictedId)gone.add(e.evictedId);
      if(e.type==='self-eviction'&&e.selfEvictedId)gone.add(e.selfEvictedId);}
    const a=s.houseguests.filter(h=>!gone.has(h.id)).map(h=>h.id);cache.set(recIndex,a);return a;
  }
  const rel=(s,a,b)=>s.relationships?.[a]?.[b]||{};
  const warmth=(s,a,b)=>{const r=rel(s,a,b);return Number(r.friendship||50)+Number(r.trust||50)*.8+Number(r.loyalty||50)*.4-Number(r.rivalry||0)*.6;};

  // ---------------- scene text banks (names + object pronouns only) ----------------
  // Each generator receives a scene object: {s,r,a,b,c,x,loc,...names} and returns a sentence group.
  const B={};
  B.nomReactNominee=[
    q=>`${q.N} pulls ${q.F} aside ${q.loc} right after the ceremony and asks whether ${q.F} had any idea this was coming. ${q.F} says ${q.H} never gave anyone a warning, and ${q.N} says the only plan now is to find out where the votes are.`,
    q=>`${q.N} is quiet ${q.loc} after being nominated, and ${q.F} sits down next to ${pr(q.s,q.N).him}. ${q.N} says it is hard to know who to trust right now. ${q.F} promises to dig around and report back tomorrow.`,
    q=>`${q.F} finds ${q.N} ${q.loc} still in shock over the nominations. ${q.N} says the first move is to talk to ${q.H}, and ${q.F} tells ${pr(q.s,q.N).him} to wait a day before saying anything that cannot be taken back.`
  ];
  B.hohExplain=[
    q=>`${q.H} explains the nominations to ${q.F} ${q.loc}, saying ${q.N1} and ${q.N2} were the cleanest names to put up this week. ${q.F} says ${pr(q.s,q.F).his} only concern is whether either of them can turn the house against ${q.H}.`,
    q=>`${q.H} tells ${q.F} ${q.loc} that it was not an easy decision. ${q.H} says ${q.N1} was the one the house would expect, and ${q.F} reminds ${q.H} to keep ${pr(q.s,q.H).his} word to the people who have been loyal.`,
    q=>`${q.F} asks ${q.H} ${q.loc} why ${q.N2} ended up on the block. ${q.H} says it was about the numbers, not a personal move, and asks ${q.F} to keep it between the two of them.`
  ];
  B.hohBackdoor=[
    q=>`${q.H} lays out the plan for ${q.F} ${q.loc}: ${q.N1} and ${q.N2} are only there to be pawns, and the real target is ${q.T}. If the veto gets used, ${q.T} goes up in the replacement spot. ${q.F} says it only works if ${q.P} does what ${q.H} expects.`,
    q=>`${q.H} walks ${q.F} through the week ${q.loc}. The backdoor on ${q.T} depends on the veto being used, and ${q.H} is nervous about how ${q.P} will play it. ${q.F} says to make sure ${q.T} does not catch on first.`
  ];
  B.nomCampaign=[
    q=>`${q.N} corners ${q.V} ${q.loc} and asks for a straight answer on whether ${q.V} would keep ${pr(q.s,q.N).him} this week. ${q.V} says it is too early to promise anything, but admits ${q.N} has not given ${pr(q.s,q.V).him} a reason to want ${pr(q.s,q.N).him} out.`,
    q=>`${q.N} makes ${pr(q.s,q.N).his} case to ${q.V} ${q.loc}, going through everything that has happened between them since week one.`,
    q=>`${q.V} tells ${q.N} ${q.loc} that ${pr(q.s,q.V).his} vote is not locked in, and ${q.N} asks ${pr(q.s,q.V).him} to at least say it to ${pr(q.s,q.N).his} face if that changes. ${q.V} agrees.`
  ];
  B.povLobby=[
    q=>`${q.N} asks ${q.P} ${q.loc} what it would take to get the veto used. ${q.P} says ${pr(q.s,q.P).his} decision is not made and that ${pr(q.s,q.P).his} own game comes first, which leaves ${q.N} unsure what to expect.`,
    q=>`${q.N} makes a pitch to ${q.P} ${q.loc} about why using the Power of Veto is the smart move this week. ${q.P} listens, asks a few questions, and promises to think it over before the ceremony.`
  ];
  B.povThinkUse=[
    q=>`${q.P} tells ${q.F} ${q.loc} that ${pr(q.s,q.P).his} gut says to use the veto, but ${q.P} is worried about who ends up in the replacement spot. ${q.F} says to wait for the ceremony and see how ${q.H} reacts.`,
    q=>`${q.F} asks ${q.P} ${q.loc} what ${pr(q.s,q.P).his} plan is for the ceremony. ${q.P} says ${pr(q.s,q.P).hes} leaning toward taking ${q.N} down, and ${q.F} says to make sure it does not cost ${q.P} ${pr(q.s,q.P).his} own safety.`
  ];
  B.povThinkHold=[
    q=>`${q.P} tells ${q.F} ${q.loc} that ${pr(q.s,q.P).hes} planning to keep the nominations the same. ${q.F} agrees that using the veto would only stir up the house, and ${q.P} says ${pr(q.s,q.P).his} job is to look out for ${pr(q.s,q.P).self}.`,
    q=>`${q.F} asks ${q.P} ${q.loc} whether the veto is staying in the box. ${q.P} says it probably is, but does not want ${q.N} to hear it before the ceremony.`
  ];
  B.targetTalk=[
    q=>`${q.A} and ${q.B} talk ${q.loc} about ${q.T}. ${q.wins} ${q.A} says ${q.T} is not someone to take to the end.`,
    q=>`${q.A} tells ${q.B} ${q.loc} that ${q.T} is the name ${pr(q.s,q.A).he} cannot stop thinking about. ${q.wins} ${q.B} says to wait for the right week.`
  ];
  B.followUpKeep=[
    q=>`${q.A} circles back to ${q.B} ${q.loc} to ask where things stand. ${q.B} tells ${pr(q.s,q.A).him} it is looking good, but asks ${pr(q.s,q.A).him} not to repeat that to anyone.`,
    q=>`${q.A} checks in with ${q.B} ${q.loc} one more time. ${q.B} says ${pr(q.s,q.B).hes} comfortable with ${pr(q.s,q.B).his} decision and that ${q.A} should not worry too much.`
  ];
  B.followUpEvade=[
    q=>`${q.A} circles back to ${q.B} ${q.loc} for a final answer. ${q.B} keeps it vague, and ${q.A} leaves the conversation without feeling any better about the week.`,
    q=>`${q.A} asks ${q.B} ${q.loc} one more time where ${pr(q.s,q.B).his} vote is. ${q.B} says ${pr(q.s,q.B).he} will not make promises, and ${q.A} notices ${q.B} is avoiding eye contact.`
  ];
  B.nomPlan=[
    q=>`${q.N} and ${q.F} map out ${q.loc} who to approach before the vote. ${q.N} says the numbers have to come from ${q.V}, and ${q.F} says ${pr(q.s,q.F).hes} going to talk to ${q.V} first.`,
    q=>`${q.F} helps ${q.N} make a list ${q.loc} of who might vote to keep ${pr(q.s,q.N).him}. ${q.V} is at the top, and they agree to be careful about how ${q.N} approaches ${pr(q.s,q.V).him}.`
  ];
  B.hohAllyCheck=[
    q=>`${q.H} checks in with ${q.F} ${q.loc} about how the house is taking the nominations. ${q.F} says most people understand, but ${q.X} has been unusually quiet.`,
    q=>`${q.F} tells ${q.H} ${q.loc} that ${q.X} has been spending a lot of time with the nominees. ${q.H} says ${pr(q.s,q.H).hes} keeping an eye on it.`
  ];
  B.tail=[
    q=>` ${q.G} joins them partway through and says ${pr(q.s,q.G).hes} staying out of it for now.`,
    q=>` ${q.G} wanders in near the end, and the conversation changes direction.`,
    q=>` ${q.G} overhears part of it and does not say anything.`
  ];
  B.hohPov=[
    q=>`${q.H} checks in with ${q.P} ${q.loc} about the veto. ${q.P} says nothing is decided yet, and ${q.H} tells ${pr(q.s,q.P).him} the nominations are not personal.`,
    q=>`${q.H} and ${q.P} talk ${q.loc} about how the week will play out. ${q.H} asks ${pr(q.s,q.P).him} to keep ${pr(q.s,q.H).his} plan in mind, and ${q.P} says ${pr(q.s,q.P).hes} not making promises.`
  ];
  // after the ceremony - veto used
  B.savedThanks=[
    q=>`${q.S} thanks ${q.P} ${q.loc} for using the Power of Veto. ${q.P} says it was the right move, and both agree to stay close as the week plays out.`,
    q=>`${q.S} tells ${q.F} ${q.loc} that ${q.P} saved ${pr(q.s,q.S).him} and ${q.S} will not forget it. ${q.F} says to make sure that gratitude is not just words when it matters.`
  ];
  B.replReact=[
    q=>`${q.R} confronts ${q.H} ${q.loc} about being named as the replacement nominee. ${q.H} says it was a tough call, and ${q.R} says ${pr(q.s,q.R).hes} not going to forget how it felt to be put up.`,
    q=>`${q.R} is furious ${q.loc} after being put on the block as the replacement, and ${q.F} tries to calm ${pr(q.s,q.R).him} down. ${q.R} says the first move is to talk to anyone who might vote to keep ${pr(q.s,q.R).him}.`,
    q=>`${q.F} checks on ${q.R} ${q.loc} after the replacement nomination. ${q.R} says ${pr(q.s,q.R).hes} blindsided and asks ${q.F} to count the votes in ${pr(q.s,q.R).his} favor.`
  ];
  B.hohDefends=[
    q=>`${q.H} tells ${q.F} ${q.loc} that putting ${q.R} up after the veto was the only move that kept ${pr(q.s,q.H).his} week on track. ${q.F} says people are going to be mad, and ${q.H} says that is a price ${pr(q.s,q.H).his} willing to pay.`
  ];
  // after the ceremony - veto NOT used
  B.vetoHeld=[
    q=>`${q.F} finds ${q.N} ${q.loc} after the ceremony and says that nothing changing is not the end of the world. ${q.N} says ${pr(q.s,q.N).hes} going to spend the next day asking anyone who will listen for a vote.`,
    q=>`${q.N} reacts ${q.loc} to ${q.P} keeping the nominations the same. ${q.F} says it could have been worse, and ${q.N} says now it comes down to who will vote to keep ${pr(q.s,q.N).him}.`,
    q=>`${q.N} and ${q.F} go over the veto ceremony ${q.loc}. ${q.N} says ${pr(q.s,q.N).hes} not surprised ${q.P} stayed out of it, and says the next two days are about campaigning.`,
    q=>`${q.F} tells ${q.N} ${q.loc} that the veto staying in the box is a message about who ${q.P} is working with. ${q.N} says ${pr(q.s,q.N).hes} going to remember it when it is ${q.P}'s turn.`
  ];
  // votes
  B.voteDeclare=[
    q=>`${q.F} asks ${q.V} ${q.loc} how ${pr(q.s,q.V).hes} voting. ${q.V} says ${q.T} is the name ${pr(q.s,q.V).he} keeps coming back to, and adds that ${q.why}.`,
    q=>`${q.V} and ${q.F} quietly agree ${q.loc} that ${q.T} is the vote this week. ${q.V} adds that ${q.why}, and the two of them agree not to say it to anyone else.`,
    q=>`${q.V} tells ${q.F} ${q.loc} that ${pr(q.s,q.V).hes} voting to evict ${q.T} this week. ${q.V} says ${q.why}, and asks ${q.F} to keep it quiet until Thursday.`,
    q=>`${q.V} lets ${q.F} know ${q.loc} where ${pr(q.s,q.V).his} vote is going. ${q.V} says ${q.T} has to go and adds that ${q.why}, and ${q.F} says ${pr(q.s,q.F).hes} thinking the same.`
  ];
  B.numbersSafe=[
    q=>`${q.E} and ${q.F} count the votes ${q.loc}. By their count ${q.against} is against ${q.E}, and ${q.F} says it would take a miracle to turn it around. ${q.E} starts thinking about what to say in the goodbye speech.`,
    q=>`${q.F} tells ${q.E} ${q.loc} that the numbers are not there. ${q.E} nods quietly, says ${pr(q.s,q.E).hes} proud of the game ${pr(q.s,q.E).he} played, and asks ${q.F} to look out for ${pr(q.s,q.E).his} friends.`
  ];
  B.numbersClose=[
    q=>`${q.E} and ${q.F} go over the votes ${q.loc} and think it could come down to one or two people. ${q.E} says ${pr(q.s,q.E).hes} making one more round of conversations before Thursday.`,
    q=>`${q.F} says ${q.loc} that ${q.E} still has a chance if ${q.M} changes ${pr(q.s,q.F).his} mind. ${q.E} says ${pr(q.s,q.E).hes} going to get to ${q.M} before the end of the day.`
  ];
  B.numbersStay=[
    q=>`${q.E} tells ${q.F} ${q.loc} that ${pr(q.s,q.E).hes} feeling better about the votes. ${q.F} says to stay quiet and not give anyone a reason to change.`
  ];
  B.goodbye=[
    q=>`${q.E} spends part of the day ${q.loc} with ${q.F}, going through the house and saying small goodbyes. ${q.F} says it is not over until it is over, but ${q.E} just smiles.`
  ];
  // ledger threads
  B.dealBroken=[
    q=>`${q.A} confronts ${q.B} ${q.loc} about the ${q.deal}. ${q.A} says ${q.B} ${q.how}, and says trust between them is going to be hard to rebuild.`,
    q=>`${q.A} tells ${q.F} ${q.loc} that ${q.B} went back on their ${q.deal}. ${q.A} says that kind of thing does not stay quiet for long.`
  ];
  B.dealKept=[
    q=>`${q.A} and ${q.B} check in ${q.loc} about their ${q.deal}. Both say it has held up so far, and agree to keep each other close.`,
    q=>`${q.B} reminds ${q.A} ${q.loc} that their ${q.deal} is still on. ${q.A} says it is the one thing in the house that has not changed.`
  ];
  B.grudgeSimmer=[
    q=>`${q.A} vents to ${q.F} ${q.loc} about ${q.B}, going back to ${q.why}. ${q.F} tells ${pr(q.s,q.A).him} to wait, and ${q.A} says ${pr(q.s,q.A).hes} making a mental list.`,
    q=>`${q.A} tells ${q.F} ${q.loc} that ${q.B} cannot be trusted, pointing to ${q.why}. ${q.F} says ${pr(q.s,q.F).hes} noticed the tension, too.`
  ];
  B.grudgeBlow=[
    q=>`${q.A} finally has it out with ${q.B} ${q.loc}, bringing up ${q.why}. ${q.B} says ${pr(q.s,q.B).hes} tired of being blamed, and the conversation ends with neither one backing down.`
  ];
  B.grudgeCool=[
    q=>`${q.A} and ${q.B} sit down ${q.loc} and try to clear the air after the tension over ${q.why}. It does not fix everything, but they agree to stop avoiding each other.`
  ];
  B.bondStrong=[
    q=>`${q.A} tells ${q.F} ${q.loc} that ${q.B} is the person ${q.A} trusts most in the house${q.why?` (${q.why})`:''}.`,
    q=>`${q.A} and ${q.B} sit together ${q.loc} and talk about how much the bond between them has helped in this game.`
  ];
  B.debt=[
    q=>`${q.A} tells ${q.F} ${q.loc} that ${pr(q.s,q.A).hes} in ${q.B}'s debt after ${q.why}, and says ${pr(q.s,q.A).hes} going to return the favor.`,
    q=>`${q.A} reminds ${q.B} ${q.loc} that ${pr(q.s,q.A).hes} not forgetting who looked out for ${pr(q.s,q.A).him} when it mattered.`
  ];
  B.backstory=[
    q=>`${q.A} and ${q.B} talk ${q.loc} about their history together: ${q.note}`,
    q=>`${q.B} brings up the past with ${q.A} ${q.loc}. ${q.note}`
  ];
  B.alliance=[
    q=>`${q.names} meet quietly ${q.loc} to talk through ${q.name} and what the group needs to do next.`
  ];
  B.afterEvict=[
    q=>`${q.A} replays the eviction vote with ${q.F} ${q.loc}. ${q.A} has not forgotten that ${q.B} voted to send ${q.ev} out.`,
    q=>`${q.F} and ${q.A} go over the vote that sent ${q.ev} home ${q.loc}. ${q.A} says ${q.B}'s vote told ${pr(q.s,q.A).him} everything about where ${q.B} stands.`
  ];
  B.slop=[q=>`${q.A} complains ${q.loc} about another week on slop and daydreams about real food.`];
  B.golden=[q=>`${q.A} shows off the ${q.item} ${q.loc} and wonders whether it will matter to anyone else.`];
  B.nap=[q=>`${q.A} gets a warning for dozing off during curfew and laughs it off ${q.loc}.`];

  function tidy(t){return t.replace(/\s+/g,' ').replace(/ ,/g,',');}

  // ---------------- scheduling ----------------
  function markers(items){
    const o={};
    items.forEach(i=>{if(i.kind!=='feed-break')return;
      if(/Nominat/i.test(i.text)&&/DOWN/.test(i.text))o.nomsDown=i.minute;
      if(/Nominat/i.test(i.text)&&/UP/.test(i.text))o.nomsUp=i.minute;
      if(/Veto Ceremony/i.test(i.text)&&/DOWN/.test(i.text))o.vetoDown=i.minute;
      if(/BACK UP/.test(i.text))o.lastUp=i.minute; });
    // FEEDS BACK UP after the veto ceremony
    const dn=items.find(i=>i.kind==='feed-break'&&/Veto Ceremony/i.test(i.text)&&/DOWN/.test(i.text));
    if(dn){const up=items.find(i=>i.kind==='feed-break'&&/BACK UP/.test(i.text)&&i.minute>dn.minute);if(up)o.vetoUp=up.minute;}
    const nd=items.find(i=>i.kind==='feed-break'&&/Nominat/i.test(i.text)&&/DOWN/.test(i.text));
    if(nd){const up=items.find(i=>i.kind==='feed-break'&&/BACK UP/.test(i.text)&&i.minute>nd.minute);if(up)o.nomsUp=up.minute;}
    return o;
  }
  function freeMinute(r,items,lo,hi){
    if(hi<=lo)return null;
    for(let k=0;k<70;k++){
      const m=lo+Math.floor(r()*(hi-lo));
      if(items.every(i=>Math.abs(i.minute-m)>=(k<30?9:5)))return m;
    }
    return null;
  }

  function apply(s){
    const st=s.story;if(!st||!window.SeasonEngine?.mulberry32)return s;
    const r=rngFor(s.seedUsed||'story');
    const recs=s.history.map((e,i)=>({e,i})).filter(x=>x.e.type==='live-feed-day');
    if(!recs.length){s.storyNarration={entries:0,adapter:!!adapter};return s;}
    const C=weekContexts(s);const alive0=new Map();
    const usedTpl={};const pick=(key,list)=>{const used=usedTpl[key]=usedTpl[key]||new Set();let idx=[...list.keys()].filter(i=>!used.has(i));if(!idx.length){used.clear();idx=[...list.keys()];}const i=idx[Math.floor(r()*idx.length)];used.add(i);return list[i];};
    const rndOf=a=>a[Math.floor(r()*a.length)];
    const pending=[];
    let total=0;const threadStage={};const doneFacts=new Set();const doneOnce=new Set();
    const byBank={};

    recs.forEach(({e:rec,i:idx})=>{
      const w=rec.week;if(typeof w!=='number')return;
      const c=C[w]||{};const day=rec.day;const rank=Math.max(0,DAYS.indexOf(day));
      const items=rec.data.feedItems;const mkr=markers(items);
      const alive=aliveAt(s,idx,alive0);const A=id=>alive.includes(id);
      const feedLo=Math.min(...items.filter(i=>i.kind!=='feed-break').map(i=>i.minute),T(10));
      const feedHi=Math.max(...items.filter(i=>i.kind!=='feed-break').map(i=>i.minute),T(24));
      const queue=[]; // {lo,hi,bank,q,ids,loc}
      const add=(bank,q,ids,lo,hi,locs)=>{ids=ids.filter(Boolean);if(new Set(ids).size!==ids.length||!ids.every(A))return;queue.push({bank,q,ids,lo,hi,loc:rndOf(locs||PRIVATE)});};
      const ally=(id,ex)=>{let best=null,bv=-1e9;alive.forEach(o=>{if(o===id||(ex||[]).includes(o))return;const v=warmth(s,id,o)+r()*10;if(v>bv){bv=v;best=o;}});return best;};
      const voters=(ex)=>alive.filter(o=>!(ex||[]).includes(o));
      const H=c.hoh,noms=c.noms||[],povId=c.pov,veto=c.veto;
      const Hn=H&&nm(s,H);
      const q0=(extra)=>Object.assign({s},extra);

      if(c.hoh&&noms.length>=2){
        const N1=noms[0],N2=noms[1];const postNomsLo=(mkr.nomsUp||T(20,50))+8;
        // ---- FRIDAY: reactions to the ceremony ----
        if(day==='Friday'){
          [N1,N2].forEach(N=>{const F=ally(N,[H,N1,N2]);if(F)add('nomReactNominee',q0({N:nm(s,N),F:nm(s,F),H:Hn}),[N,F],postNomsLo,feedHi);});
          const F=ally(H,[N1,N2]);if(F)add('hohExplain',q0({H:Hn,F:nm(s,F),N1:nm(s,N1),N2:nm(s,N2)}),[H,F],postNomsLo,feedHi,['HOH Room']);
        }
        // ---- SATURDAY / SUNDAY: campaigning and veto talk (veto still undecided) ----
        if(day==='Saturday'||day==='Sunday'||(day==='Monday')){
          const hi=day==='Monday'?(mkr.vetoDown||T(15,20))-12:feedHi;
          if(day==='Saturday'){
            [N1,N2].forEach(N=>{const V=ally(N,[H,N1,N2]);if(V&&!(N===povId))add('nomCampaign',q0({N:nm(s,N),V:nm(s,V)}),[N,V],feedLo,hi);});
            if(c.backdoorId&&c.pov&&A(c.backdoorId)&&!doneOnce.has('bd'+w)){doneOnce.add('bd'+w);const F=ally(H,[N1,N2]);if(F)add('hohBackdoor',q0({H:Hn,F:nm(s,F),N1:nm(s,N1),N2:nm(s,N2),T:nm(s,c.backdoorId),P:nm(s,povId)}),[H,F],feedLo,hi,['HOH Room']);}
          }
          if(day==='Sunday'||day==='Monday'){
            [N1,N2].filter(N=>N!==povId).slice(0,1).forEach(N=>{if(povId)add('povLobby',q0({N:nm(s,N),P:nm(s,povId)}),[N,povId],feedLo,hi);});
            if(povId&&veto){
              const F=ally(povId,[H,N1,N2]);
              const N=[N1,N2].find(x=>x!==povId)||N1;
              if(F)add(veto.used?'povThinkUse':'povThinkHold',q0({P:nm(s,povId),F:nm(s,F),H:Hn,N:nm(s,veto.used?(veto.saved||N):N)}),[povId,F],feedLo,hi);
              if(day==='Monday'&&povId!==H)add('hohPov',q0({H:Hn,P:nm(s,povId)}),[H,povId],feedLo,hi,['HOH Room','Kitchen']);
            }
          }
        }
        // ---- AFTER THE CEREMONY: fallout from what really happened ----
        const postVetoLo=day==='Monday'?(mkr.vetoUp||T(16))+14:feedLo;
        if(veto&&(day==='Monday'||day==='Tuesday'||day==='Wednesday')){
          if(veto.used&&veto.saved&&veto.saved!==veto.winner){
            if(day==='Monday'||day==='Tuesday'){const F=ally(veto.saved,[veto.winner,H]);add('savedThanks',q0({S:nm(s,veto.saved),P:nm(s,veto.winner),F:F?nm(s,F):'a friend'}),[veto.saved,veto.winner],postVetoLo,feedHi);}
          }
          if(veto.used&&veto.repl&&veto.repl!==H){
            if(day==='Monday'||day==='Tuesday'){const F=ally(veto.repl,[H]);if(F)add('replReact',q0({R:nm(s,veto.repl),H:Hn,F:nm(s,F)}),day==='Monday'?[veto.repl,H]:[veto.repl,F],postVetoLo,feedHi);}
            if(day==='Tuesday'){const F=ally(H,[veto.repl]);if(F)add('hohDefends',q0({H:Hn,R:nm(s,veto.repl),F:nm(s,F)}),[H,F],postVetoLo,feedHi,['HOH Room']);}
          }
          if(!veto.used&&povId){
            [N1,N2].filter(N=>N!==povId).forEach((N,k)=>{if(k===0&&(day==='Monday'||day==='Tuesday')){const F=ally(N,[H,N1,N2]);if(F)add('vetoHeld',q0({N:nm(s,N),P:nm(s,povId),F:nm(s,F)}),[N,F],postVetoLo,feedHi);}});
          }
        }
        // ---- VOTES: declarations and counts ----
        if(c.ev&&(day==='Wednesday'||day==='Thursday-pre-eviction'||day==='Tuesday')){
          const fn=c.ev.noms;const votes=c.ev.votes;const hi=day==='Thursday-pre-eviction'?T(16,30):feedHi;
          const sample=day==='Tuesday'?[]:votes.filter(v=>A(v.voterId)).sort(()=>r()-.5).slice(0,day==='Wednesday'?2:1);
          sample.forEach(v=>{const F=ally(v.voterId,[v.targetId,...fn]);if(!F)return;
            const rr=rel(s,v.voterId,v.targetId);const whys=Number(rr.rivalry||0)>=35?['they have never really trusted each other','there has been tension between them for a while']:Number(rr.friendship||50)>=65?['it hurts, but it is the best move for '+pr(s,v.voterId).his+' game','it is a hard vote, but '+pr(s,v.voterId).he+' has to look out for '+pr(s,v.voterId).self]:['it is the move that keeps the right people safe','the numbers point that way','the house seems to be going that way'];const why=whys[Math.floor(r()*whys.length)];
            add('voteDeclare',q0({V:nm(s,v.voterId),F:nm(s,F),T:nm(s,v.targetId),why}),[v.voterId,F],feedLo,hi);});
          fn.forEach(E=>{if(!A(E)||day==='Tuesday')return;
            const against=votes.filter(v=>v.targetId===E).length,tot=Math.max(1,votes.length),ratio=against/tot;
            const F=ally(E,[...fn,H]);if(!F)return;
            if(day==='Wednesday'||day==='Thursday-pre-eviction'){
              const bank=ratio>=.7?'numbersSafe':ratio>=.4?'numbersClose':'numbersStay';if(day==='Thursday-pre-eviction'&&bank==='numbersStay')return;
              const M=ally(E,[...fn,H,F]);
              add(bank,q0({E:nm(s,E),F:nm(s,F),against:(ratio>=.9?'nearly every vote':'most of the house'),M:M?nm(s,M):'a swing vote'}),[E,F],feedLo,hi);
            }
            if(day==='Thursday-pre-eviction'&&c.ev.out===E&&ratio>=.6)add('goodbye',q0({E:nm(s,E),F:nm(s,F)}),[E,F],feedLo,hi,ANY);
          });
        }
      }

      if(c.hoh&&noms.length>=2&&(day==='Sunday'||day==='Tuesday')){
        const N=noms[day==='Sunday'?0:1];if(N!==povId){const F=ally(N,[H,...noms]);const V=ally(N,[H,...noms,F]);if(F&&V)add('nomPlan',q0({N:nm(s,N),F:nm(s,F),V:nm(s,V)}),[N,F],feedLo,feedHi);}
        const Fh=ally(H,noms);const X=ally(noms[0],[H,...noms,Fh]);if(Fh&&X)add('hohAllyCheck',q0({H:Hn,F:nm(s,Fh),X:nm(s,X)}),[H,Fh],feedLo,feedHi,['HOH Room','Kitchen','Backyard — Patio']);
      }
      // ---- house politics: who is becoming a threat (uses the real competition record) ----
      if(['Saturday','Sunday','Tuesday','Wednesday'].includes(day)&&c.hoh){
        const wins={};for(let k=0;k<idx;k++){const e2=s.history[k];if(['hoh','hoh-de','pov','pov-de'].includes(e2.type)&&e2.winnerId)wins[e2.winnerId]=(wins[e2.winnerId]||0)+1;}
        const cand=alive.filter(x=>x!==H);
        if(cand.length>=4){
          const a=cand[Math.floor(r()*cand.length)];const b=ally(a,[H]);
          if(b){
            const pool=alive.filter(x=>x!==a&&x!==b&&warmth(s,a,x)<warmth(s,a,b)-8);
            pool.sort((x,y)=>((wins[y]||0)*2+Number(hgOf(s,y)?.ratings?.strategic||50)/30)-((wins[x]||0)*2+Number(hgOf(s,x)?.ratings?.strategic||50)/30));
            const T2=pool[0];
            if(T2){const n=wins[T2]||0;add('targetTalk',q0({A:nm(s,a),B:nm(s,b),T:nm(s,T2),wins:n>0?`${nm(s,T2)} has already won ${n} competition${n>1?'s':''} this season.`:`${nm(s,T2)} has been flying under the radar, which is exactly what makes ${pr(s,T2).him} dangerous.`}),[a,b],feedLo,feedHi);}
          }
        }
      }
      // ---- ledger: broken / kept deals and grudge arcs ----
      st.facts.forEach(f=>{
        if(doneFacts.has(f.id))return;
        if(f.kind==='deal-broken'||f.kind==='deal-kept'){
          const due=(f.src==='nominations')?(w===f.week&&rank>=2):(f.src==='veto-ceremony')?(w===f.week&&rank>=5):(w>f.week||(w===f.week&&rank>=7));
          const stop=w>f.week+1;if(stop){doneFacts.add(f.id);return;}
          if(!due)return;
          const d=st.deals.find(x=>x.id===f.dealId);if(!d)return;
          const lab=window.StoryLedger.DEAL_LABEL[d.type].toLowerCase();
          const how=f.src==='nominations'?'put '+(nm(s,f.actors[1]))+' on the block':f.src==='veto-ceremony'?'kept the veto in the box':f.src==='eviction'?'voted against '+nm(s,f.actors[1]):'did not follow through';
          if(f.kind==='deal-broken'){const Fx=ally(f.actors[0],[f.actors[1]]);add('dealBroken',q0({A:nm(s,f.actors[1]),B:nm(s,f.actors[0]),deal:lab,how:'' +how.replace(nm(s,f.actors[1]),'them'),F:Fx?nm(s,Fx):'a friend'}),[f.actors[1],f.actors[0]],feedLo,feedHi);}
          else if(!doneOnce.has('k'+f.dealId+w)){doneOnce.add('k'+f.dealId+w);add('dealKept',q0({A:nm(s,f.actors[0]),B:nm(s,f.actors[1]),deal:lab}),[f.actors[0],f.actors[1]],feedLo,feedHi);}
          doneFacts.add(f.id);
        }
        if(f.kind==='backstory'&&w>=1&&rank>=1&&rank<=5&&!doneOnce.has('bs'+f.id)){doneOnce.add('bs'+f.id);add('backstory',q0({A:nm(s,f.actors[0]),B:nm(s,f.actors[1]),note:f.text}),[f.actors[0],f.actors[1]],feedLo,feedHi);doneFacts.add(f.id);}
        if(f.kind==='alliance'&&w===1&&rank>=2&&!doneOnce.has('al'+f.id)){doneOnce.add('al'+f.id);const ids=f.actors.slice(0,3);add('alliance',q0({names:ids.map(i=>nm(s,i)).join(', '),name:f.text.split(' is ')[0]}),ids,feedLo,feedHi);doneFacts.add(f.id);}
        if(f.kind==='evicted'&&w===f.week+1&&rank<=1){
          const ev=f.about[0];const e2=s.history.find(e=>e.type==='eviction'&&e.id===f.eventId);const vs=(e2&&e2.votes)||[];
          const against=vs.filter(v=>v.targetId===ev).map(v=>v.voterId);
          let bf=null,bv=-1;alive.forEach(h=>{if(against.includes(h))return;const v=Number(rel(s,h,ev).friendship||50);if(v>bv){bv=v;bf=h;}});
          const voterBy=against.filter(A);
          if(bf&&voterBy.length&&bv>=60){const b=voterBy[Math.floor(r()*voterBy.length)];const F=ally(bf,[b,ev]);if(F)add('afterEvict',q0({A:nm(s,bf),B:nm(s,b),F:nm(s,F),ev:nm(s,ev)}),[bf,F],feedLo,feedHi,ANY);}
          doneFacts.add(f.id);
        }
      });
      // ongoing threads as staged arcs: simmer -> blowup -> cooldown
      if(rank>=2&&rank<=6&&r()<.5){
        const open=st.threads.filter(t=>t.status==='open'&&t.weight>=2&&A(t.aId)&&A(t.bId)&&t.week<=w);
        if(open.length){
          const t=open[Math.floor(r()*open.length)];const key=t.kind+':'+t.aId+':'+t.bId;const stg=(threadStage[key]=threadStage[key]||{n:0,last:-9});
          if(stg.last<=w*8+rank-9){
            const F=ally(t.aId,[t.bId]);const why=whyText(t)||'what happened earlier';
            let bank;
            if(t.kind==='grudge'){bank=stg.n===0?'grudgeSimmer':stg.n===1&&t.weight>=3?'grudgeBlow':stg.n>=2?'grudgeCool':'grudgeSimmer';}
            else if(t.kind==='bond')bank='bondStrong';else bank='debt';
            if(bank==='grudgeBlow'||bank==='grudgeCool')add(bank,q0({A:nm(s,t.aId),B:nm(s,t.bId),why}),[t.aId,t.bId],feedLo,feedHi);
            else if(F)add(bank,q0({A:nm(s,t.aId),B:nm(s,t.bId),F:nm(s,F),why}),[t.aId,F],feedLo,feedHi);
            stg.n++;stg.last=w*8+rank;
          }
        }
      }
      // house-rule flavour from the real events of this week
      if(rank===1||rank===3||rank===5){
        s.history.forEach(e=>{if(e.week!==w)return;
          const key=e.type+':'+e.id;if(doneOnce.has(key))return;
          if(e.type==='golden-item'&&A(e.winnerId)){doneOnce.add(key);add('golden',q0({A:nm(s,e.winnerId),item:e.item}),[e.winnerId],feedLo,feedHi,ANY);}
          if(e.type==='no-napping'&&A(e.winnerId)){doneOnce.add(key);add('nap',q0({A:nm(s,e.winnerId)}),[e.winnerId],feedLo,feedHi,ANY);}
          if(e.type==='have-nots'&&e.haveNotIds&&e.haveNotIds[0]&&A(e.haveNotIds[0])){doneOnce.add(key);add('slop',q0({A:nm(s,e.haveNotIds[0])}),[e.haveNotIds[0]],feedLo,feedHi,ANY);}
        });
      }

      // ---- follow-ups: a campaign pitch is revisited a day or two later, and the answer matches the real vote ----
      pending.filter(p0=>p0.week===w&&rank>p0.rank&&rank<=p0.rank+2&&!p0.done).forEach(p0=>{
        if(!A(p0.a)||!A(p0.b)||!c.ev)return;
        const v=c.ev.votes.find(x=>x.voterId===p0.b);if(!v)return;
        p0.done=true;
        add(v.targetId===p0.a?'followUpEvade':'followUpKeep',q0({A:nm(s,p0.a),B:nm(s,p0.b)}),[p0.a,p0.b],feedLo,Math.min(feedHi,day==='Thursday-pre-eviction'?T(16,30):feedHi));
      });
      // ---- place the queued scenes ----
      let placed=0;
      queue.forEach(sc=>{
        if(placed>=9)return;
        const lo=Math.max(sc.lo,feedLo),hi=Math.min(sc.hi,feedHi);
        const m=freeMinute(r,items,lo,hi);if(m==null)return;
        const bank=B[sc.bank];const tpl=pick(sc.bank,bank);
        sc.q.loc=LOC[sc.loc]||'in the kitchen';
        let text=tidy(tpl(sc.q));
        const ids=sc.ids.slice();
        if(!['dealBroken','dealKept','backstory','alliance','grudgeBlow','grudgeCool','goodbye','golden','nap','slop','bondStrong','debt'].includes(sc.bank)&&r()<.3&&ids.length===2){
          const G=ally(ids[0],ids);
          if(G&&alive.includes(G)){sc.q.G=nm(s,G);text+=tidy(pick('tail',B.tail)(sc.q));ids.push(G);}
        }
        sc.ids=ids;
        items.push({time:timeLabel(m),minute:m,text,participants:sc.ids.slice(0,3),kind:'story',location:sc.loc,storyBank:sc.bank});
        if(sc.bank==='nomCampaign')pending.push({a:sc.ids[0],b:sc.ids[1],week:w,rank});
        placed++;total++;byBank[sc.bank]=(byBank[sc.bank]||0)+1;
      });
      items.sort((a,b)=>a.minute-b.minute);
      rec.data.participants=[...new Set(items.flatMap(x=>x.participants||[]))];
    });
    s.storyNarration={entries:total,adapter:!!adapter,byBank};
    return s;
  }
  function whyText(t){
    const m={nominated:'being nominated',replacement:'being named as a replacement nominee','broken-deal':'a broken deal','voted-out':'how the vote went','voted-out-friend':'a friend sent home','veto-save':'the veto save',bracelet:'the first Friendship Bracelet','save-a-friend':'the Save a Friend apple','kept-deal':'the deal they kept'};
    return m[t.why]||(t.why&&t.why!=='history'?t.why:'');
  }

  // ---------------- spoiler-safe chapters for the Story tab ----------------
  // Only events at or before `upTo` (the reveal pointer) are told, and a story beat is told
  // only once the event that caused it has been revealed.
  function listJoin(a){return a.length<=1?(a[0]||''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];}
  function chapters(s,upTo){
    const out=[];if(!s||!s.history)return out;
    const N=(id)=>nm(s,id);
    const evs=s.history.slice(0,(typeof upTo==='number'?upTo:s.history.length-1)+1);
    const weeks={};
    evs.forEach(e=>{if(typeof e.week!=='number'||e.week<1)return;(weeks[e.week]=weeks[e.week]||[]).push(e);});
    Object.keys(weeks).map(Number).sort((a,b)=>a-b).forEach(w=>{
      const E=weeks[w];const rev=new Set(E.map(e=>e.type));const ps=[];
      const hoh=E.find(e=>e.type==='hoh'||e.type==='hoh-de'),noms=E.find(e=>e.type==='nominations'),pov=E.find(e=>e.type==='pov'),vc=E.find(e=>e.type==='veto-ceremony'),ev=E.filter(e=>e.type==='eviction');
      const st=s.story;
      const sw=E.find(e=>e.type==='swap');
      if(sw)ps.push(`The Swap rewrites the house: ${N(sw.winnerId)} takes ${N(sw.evictedId)}'s place and ${N(sw.evictedId)} leaves.`);
      if(hoh){
        let t=`${N(hoh.winnerId)} wins Head of Household`;
        if(noms){t+=` and nominates ${listJoin((noms.nomineeIds||[]).map(N))}`;
          if(noms.backdoorPlanActive&&vc)t+=`, with the real target being ${N(noms.backdoorTargetId)}`;
          t+='.';}
        else t+='.';
        ps.push(t);
        if(noms&&st){
          const F=(st.threads||[]).filter(x=>x.week===w&&x.why==='nominated'&&x.weight>=2&&x.bId===hoh.winnerId).slice(0,2);
          if(F.length)ps.push(`${listJoin(F.map(x=>N(x.aId)))} ${F.length>1?'leave':'leaves'} the ceremony with a grudge against ${N(hoh.winnerId)}.`);
        }
      }
      if(pov&&vc){
        let t=`${N(pov.winnerId)} wins the Power of Veto`;
        if(vc.vetoUsed&&vc.savedId&&vc.savedId!==vc.winnerId)t+=`, uses it on ${N(vc.savedId)}${vc.replacementId?`, and ${N(vc.replacementId)} goes up as the replacement`:''}.`;
        else if(vc.vetoUsed)t+=` and saves ${pr(s,vc.winnerId).self}.`;
        else t+=' and leaves the nominations as they are.';
        ps.push(t);
        if(st){
          const D=(st.threads||[]).filter(x=>x.week===w&&x.why==='veto-save'&&x.weight>=2).slice(0,1);
          D.forEach(x=>ps.push(`${N(x.aId)} now owes ${N(x.bId)} one.`));
          const R=(st.threads||[]).filter(x=>x.week===w&&x.why==='replacement'&&x.weight>=2).slice(0,1);
          R.forEach(x=>ps.push(`${N(x.aId)} is furious about being put up as the replacement.`));
        }
      }else if(pov)ps.push(`${N(pov.winnerId)} wins the Power of Veto.`);
      if(st){
        st.facts.filter(f=>f.week===w&&(f.kind==='deal-broken'||f.kind==='deal-kept')).forEach(f=>{
          const src=f.src==='eviction'?rev.has('eviction'):f.src==='nominations'?rev.has('nominations'):f.src==='veto-ceremony'?rev.has('veto-ceremony'):false;
          if(src)ps.push(f.text.replace(/\.$/,'')+'.');
        });
      }
      ev.forEach(e=>{
        const tot=(e.votes||[]).length;const against=(e.votes||[]).filter(v=>v.targetId===e.evictedId).length;
        const two=(e.nomineeIds||[]).length===2;
        let t=`${N(e.evictedId)} is evicted${tot?(two?`, ${against}–${tot-against}`:` with ${against} of ${tot} votes`):''}.`;
        if(two&&tot&&against===tot)t=`${N(e.evictedId)} is evicted in a unanimous vote.`;
        else if(two&&tot&&against>tot-against&&against-(tot-against)<=2)t=`${N(e.evictedId)} is evicted in a close ${against}–${tot-against} vote.`;
        ps.push(t);
        if(st){
          const G=(st.threads||[]).filter(x=>x.week===w&&(x.why==='voted-out-friend'||x.why==='voted-out')&&x.weight>=1&&x.aId!==e.evictedId).slice(0,1);
          G.forEach(x=>ps.push(`${N(x.aId)} will not forget how ${N(x.bId)} voted.`));
        }
      });
      const wn=E.find(e=>e.type==='winner');
      if(wn&&s.finale&&s.finale.winnerId)ps.push(`${N(s.finale.winnerId)} wins Big Brother 19.`);
      if(ps.length)out.push({week:w,title:`Week ${w}`,paragraphs:[ps.join(' ')]});
    });
    return out;
  }

  // ---- Optional AI adapter (off by default; offline text is always the fallback) ----
  async function rewrite(s,opts){
    opts=opts||{};
    const endpoint=String(opts.endpoint||'').trim();
    if(!endpoint)throw new Error('No endpoint set');
    const max=opts.maxItems||40;
    const items=[];
    s.history.forEach(e=>{if(e.type==='live-feed-day')(e.data.feedItems||[]).forEach(it=>{if(it.kind==='story'&&!it.aiText)items.push(it);});});
    const chosen=items.slice(0,max);let ok=0,fail=0;
    for(const it of chosen){
      try{
        const names=(it.participants||[]).map(id=>nm(s,id));
        const prompt='Rewrite this Big Brother live-feed entry as 1-3 vivid sentences in the style of a feed-watcher recap. Keep every fact. Do not add events, names, or outcomes. Keep these names exactly: '+names.join(', ')+'.\n\nEntry: '+it.text;
        const res=await fetch(endpoint,{method:'POST',headers:Object.assign({'Content-Type':'application/json'},opts.token?{Authorization:'Bearer '+opts.token}:{}),body:JSON.stringify({prompt,max_tokens:160})});
        if(!res.ok)throw new Error('HTTP '+res.status);
        const j=await res.json();const txt=String(j.text||j.output||'').trim();
        const valid=txt&&txt.length<=Math.max(160,it.text.length*2.5)&&names.every(n=>txt.includes(n));
        if(!valid)throw new Error('rejected');
        it.originalText=it.text;it.text=txt;it.aiText=true;ok++;
      }catch(err){fail++;}
      if(opts.onProgress)opts.onProgress(ok+fail,chosen.length);
    }
    s.storyNarration=Object.assign(s.storyNarration||{},{adapter:true,aiRewritten:ok,aiFailed:fail});
    return {ok,fail,total:chosen.length};
  }

  window.Narrator={apply,rewrite,chapters,setAdapter:f=>{adapter=typeof f==='function'?f:null;},hasAdapter:()=>!!adapter};
})();
