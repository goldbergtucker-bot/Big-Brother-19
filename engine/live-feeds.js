/*
 * BIG BROTHER 19 CUSTOM SIMULATOR — LIVE FEEDS (V23: real-dialogue feed engine)
 *
 * Optional presentation/story layer. It never changes competitions, nominees,
 * veto decisions, eviction votes, powers, placements, or the winner.
 * When enabled, it inserts ONE complete live-feed page for each day.
 *
 * Every feed entry is a short scene between real HouseGuests: a location,
 * a list of participants and actual lines of dialogue. Scenes are chosen from
 * what the simulator already decided (who holds HOH, who is nominated, who won
 * the Veto, how people actually voted, alliances, relationship stats) and are
 * gated by time of day, so nobody talks about something before it has happened.
 *
 * Nothing in this file writes to relationships, alliances, powers or results.
 */
(function(){
  const LiveFeeds={};
  const pick=a=>a&&a.length?a[Math.floor(Math.random()*a.length)]:null;
  const shuffle=a=>{a=(a||[]).slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
  const chance=p=>Math.random()<p;
  const timeLabel=minute=>{const h=Math.floor(minute/60)%24,m=minute%60,ap=h>=12?'PM':'AM',hr=h%12||12;return `${hr}:${String(m).padStart(2,'0')} ${ap} BBT`;};
  const clean=v=>String(v||'').replace(/\s+/g,' ').trim();
  const lowerFirst=t=>/^(The|That|That's|This|It|It's|You|You're|We|We're|My|Your|Nobody|Everybody|Everyone|People|If|When|Then|There|There's|What|Who|Why|How|Do|Does|Did|Is|Are|Can|Could|Would|Should|Maybe|Please|Just|Let's|Don't|Not|No|And|But|So|Because|Okay|Honestly|Ha|Thanks|Thank)\b/.test(t)?t.charAt(0).toLowerCase()+t.slice(1):t;
  const joinNames=a=>a.length<=1?(a[0]||''):a.length===2?`${a[0]} and ${a[1]}`:`${a.slice(0,-1).join(', ')} and ${a[a.length-1]}`;
  const DAYS=['Thursday','Friday','Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday-pre-eviction'];

  /* ---------- reading simulator data (read-only) ---------- */
  function fullName(p){return `${p?.firstName||''} ${p?.lastName||''}`.trim()||`Houseguest ${p?.slot||''}`;}
  function nick(p){return clean(p?.displayName)||clean(p?.firstName)||fullName(p);}
  function rel(s,a,b){return s.relationships?.[a?.id]?.[b?.id]||{friendship:50,trust:50,loyalty:50,respect:50,attraction:0,rivalry:0,type:'Unspecified'};}
  function socialScore(s,a,b){const r=rel(s,a,b);return (r.friendship||0)*.28+(r.trust||0)*.25+(r.loyalty||0)*.16+(r.respect||0)*.16+(r.attraction||0)*.12-(r.rivalry||0)*.35;}
  const CLOSE_TYPES=['Best Friends','Close Friends','Bromance','Showmance','Family','Allies','Secret Pair','Mentor / Mentee'];
  function tone(s,a,b){
    const r1=rel(s,a,b),r2=rel(s,b,a);
    const t=[r1.type,r2.type];
    if(t.includes('Rivalry'))return 'tense';
    const rv=Math.max(r1.rivalry||0,r2.rivalry||0),fr=Math.min(r1.friendship||50,r2.friendship||50),tr=Math.min(r1.trust||50,r2.trust||50);
    if(rv>=55||fr<30||tr<28)return 'tense';
    if(t.some(x=>CLOSE_TYPES.includes(x))&&rv<40)return 'close';
    if(fr>=68&&tr>=58)return 'close';
    if(t.includes('Frenemies')||(rv>=35&&fr>=40))return 'frenemy';
    return 'neutral';
  }
  function flirtScore(s,a,b){
    const r1=rel(s,a,b),r2=rel(s,b,a);let v=Math.max(r1.attraction||0,r2.attraction||0);
    if([r1.type,r2.type].some(x=>x==='Showmance'||x==='Secret Pair'))v=Math.max(v,80);
    return v;
  }

  /* ---------- the user's own feed notes: used to steer who is who, never printed as narration ---------- */
  function notes(s){return s.season?.liveFeedProfile||{};}
  function contextLines(s){
    const p=notes(s);
    return [['Backstory',p.backstories],['Prior relationship history',p.priorRelationships],['Personality notes',p.personalities],['Conflict / romance context',p.conflictsAndRomance],['Recurring personal topics',p.recurringTopics],['Feed direction',p.feedInstructions]]
      .filter(([,v])=>clean(v)).map(([label,v])=>({label,text:clean(v)}));
  }
  const sentences=t=>clean(t).split(/(?<=[.!?])\s+|\n+/).map(clean).filter(Boolean);
  const VOICE_WORDS={
    loud:/\b(loud|cocky|brash|obnoxious|big personality|over the top|extrovert|confident|trash.?talk|showboat)/i,
    sarcastic:/\b(sarcastic|sarcasm|dry|witty|snarky|deadpan|roast)/i,
    sweet:/\b(sweet|kind|nice|warm|caring|nurtur|gentle|wholesome|mom|supportive)/i,
    anxious:/\b(anxious|paranoid|nervous|worrier|worry|insecure|overthink|emotional|sensitive|stress)/i,
    chill:/\b(chill|laid.?back|relaxed|easygoing|calm|quiet|mellow|low.?key)/i,
    strategic:/\b(strateg|schemer|scheming|calculat|manipulat|mastermind|game.?player|gamebot|analytical|puppet)/i,
    blunt:/\b(blunt|direct|hothead|hot.?headed|temper|aggressive|confrontational|argumentative|intense|honest to a fault|opinionated)/i,
    flirty:/\b(flirt|charming|charmer|ladies.? man|player|romantic|smooth)/i,
    goofy:/\b(goofy|funny|joker|class clown|silly|comedian|prankster|hilarious|jokes)/i
  };
  const VOICE_KEYS=Object.keys(VOICE_WORDS);
  const INTEREST_WORDS={cooking:/\b(chef|cook|baker|baking|foodie)/i,fitness:/\b(gym|fitness|trainer|athlete|bodybuild|crossfit|runner|workout)/i,music:/\b(music|singer|dj|guitar|rapper|band|musician)/i,gaming:/\b(gamer|gaming|video games?|esports)/i,pets:/\b(dog|cat|pets?|puppy|animal)/i,travel:/\b(travel|flight attendant|pilot|backpack)/i,family:/\b(mom|dad|kids?|daughter|son|wife|husband|family|parent)/i,school:/\b(student|college|teacher|professor|school)/i,fashion:/\b(model|fashion|stylist|makeup|designer)/i,sports:/\b(football|basketball|soccer|baseball|hockey|coach|sports?)/i};
  const FLAT=['loud','sarcastic','sweet','anxious','chill','strategic','blunt','flirty','goofy'];
  function hashStr(str){let h=7;for(let i=0;i<str.length;i++)h=(h*31+str.charCodeAt(i))>>>0;return h;}
  const PERSONAS=new WeakMap();   // kept outside the saved game state so nothing extra is persisted
  function personaFor(s,p){
    let cache=PERSONAS.get(s);if(!cache){cache={};PERSONAS.set(s,cache);}
    if(cache[p.id])return cache[p.id];
    const names=[p.firstName,p.lastName,p.displayName].filter(Boolean).map(x=>x.toLowerCase()).filter(x=>x.length>2);
    const mine=[];const pr=notes(s);
    [pr.personalities,pr.backstories,pr.conflictsAndRomance].forEach(t=>sentences(t).forEach(sn=>{const l=sn.toLowerCase();if(names.some(n=>l.includes(n)))mine.push(sn);}));
    const blob=mine.join(' ');
    let voice=VOICE_KEYS.find(k=>VOICE_WORDS[k].test(blob));
    if(!voice){
      const r=p.ratings||{};
      if((r.strategic||50)>=68)voice='strategic';
      else if((r.social||50)>=68)voice=pick(['sweet','goofy','flirty']);
      else if((r.physical||50)>=70)voice=pick(['loud','chill']);
      else voice=FLAT[hashStr(p.id+(s.season?.name||''))%FLAT.length];
    }
    const interests=Object.keys(INTEREST_WORDS).filter(k=>INTEREST_WORDS[k].test(blob));
    const lead=(VOICE[voice]||VOICE.chill).pre;
    return cache[p.id]={voice,interests,tic:lead[hashStr(p.id+'|tic')%lead.length]};
  }
  function feedWants(s){
    const t=clean(notes(s).feedInstructions).toLowerCase();
    return {
      strategy:/strateg|game talk|game-focused|competitive/.test(t),
      casual:/casual|social|everyday|personal|downtime|non-game|bonding/.test(t),
      drama:/argument|fight|drama|confront|tension|clash/.test(t),
      campaign:/campaign|vote count|pitch/.test(t),
      lateNight:/late.?night|whisper|after dark/.test(t)
    };
  }
  function topicsFrom(s){
    const raw=clean(notes(s).recurringTopics);if(!raw)return [];
    return raw.split(/[,;\n•]+|\band\b/i).map(clean).filter(x=>x&&x.split(' ').length<=4&&x.length>=3&&x.length<=32);
  }
  function romanceBoost(s,a,b){
    const t=clean(notes(s).conflictsAndRomance).toLowerCase();if(!t)return false;
    return sentences(t).some(sn=>{const l=sn.toLowerCase();return /showmance|flirt|crush|romance|romantic|chemistry|attract/.test(l)&&[a,b].every(p=>[p.firstName,p.displayName].filter(Boolean).some(n=>n.length>2&&l.includes(n.toLowerCase())));});
  }

  /* ---------- voice layer: personality colours how a line is delivered ---------- */
  const VOICE={
    loud:{pre:['Dude,','Bro,','Oh my god,','Come on,','Hold on,'],post:[],mark:'!'},
    sarcastic:{pre:['Oh sure,','Wow, okay,','I mean, obviously,','Cool, cool,'],post:[],mark:'.'},
    sweet:{pre:['Honestly,','Aw,','I mean,','Gosh,'],post:[],mark:'.'},
    anxious:{pre:['I mean,','Okay, so,','Ugh,','Okay, okay,'],post:[' I\'m freaking out a little.',' Is that crazy?'],mark:'...'},
    chill:{pre:['Honestly,','I mean,','Eh,','Look,'],post:[],mark:'.'},
    strategic:{pre:['Look,','Realistically,','Here\'s the thing,','Think about it,'],post:[],mark:'.'},
    blunt:{pre:['Honestly?','Real talk,','Look,','I\'ll be straight with you:'],post:[],mark:'.'},
    flirty:{pre:['Not gonna lie,','Honestly,','I mean,'],post:[],mark:'.'},
    goofy:{pre:['Dude,','I mean,','Okay,','Listen,'],post:[],mark:'!'}
  };
  const NAMESETS=new WeakMap();
  function nameSet(s){
    let n=NAMESETS.get(s);if(n)return n;n=new Set();
    (s.houseguests||[]).forEach(p=>[p.firstName,p.lastName,p.displayName].forEach(x=>{clean(x).split(' ').forEach(w=>{if(w)n.add(w);});}));
    NAMESETS.set(s,n);return n;
  }
  // Put a spoken lead-in in front of a sentence and fix the capital letter, except for I-words and names.
  function decap(s,t){
    const m=/^[A-Za-z']+/.exec(t);if(!m)return t;
    const w=m[0],base=w.replace(/'s$/,'');
    if(/^I($|')/.test(w)||nameSet(s).has(base)||(w.length>1&&w===w.toUpperCase()))return t;
    return t.charAt(0).toLowerCase()+t.slice(1);
  }
  const SOFT_PRE=['Honestly,','I mean,','Okay,'];
  function flavor(s,p,text,idx,kind){
    const v=VOICE[personaFor(s,p).voice];if(!v||text.length<14)return text;
    const soft=kind==='emotional'||kind==='personal'||kind==='flirt';
    let t=text;
    // Delivery: chill people flatten the exclamation marks, loud people add them, anxious people trail off.
    if(v.mark==='.'&&text.length<110&&/!$/.test(t)&&chance(.6))t=t.replace(/!$/,'.');
    else if(v.mark==='!'&&text.length<110&&/\.$/.test(t)&&chance(.3))t=t.replace(/\.$/,'!');
    else if(v.mark==='...'&&text.length<100&&/\.$/.test(t)&&chance(.14))t=t.replace(/\.$/,'...');
    if(t.length>150||/\?$/.test(t)||idx===0)return t;
    if(/^(Yeah|No|Okay|Ok|Wait|Honestly|Look|Dude|Bro|Oh|Aw|Real talk|Think|Listen|Hold on|Ugh|Right|Sure|Ha|Hey|Thanks|Thank|I mean|Eh|Come on|Wow|Cool|Shocking|Gosh|Sorry|Not gonna|Between us|Here\'s|Realistically|Math|So|Fine|Great|Exactly|Please|Stop|Seriously)\b/i.test(t))return t;
    if(chance(.22)){const pre=soft?pick(SOFT_PRE):(chance(.6)?personaFor(s,p).tic:pick(v.pre));return `${pre} ${/[,]$/.test(pre)?decap(s,t):t}`;}
    if(v.post.length&&chance(.06)&&/[.!]$/.test(t)&&t.length<80&&!/\?/.test(t))return t+pick(v.post);
    return t;
  }

  /* ---------- week timeline: what has happened, and when the house learns it ---------- */
  function firstOf(evs,type,pred){return evs.find(e=>e.type===type&&(!pred||pred(e)))||null;}
  const a_feed=a=>!!a.feed;
  function buildWeek(s,week,evs,allHistory){
    const std=e=>e.phase!=='double-eviction'&&e.phase!=='premiere';
    const W={week,evs};
    W.hoh=firstOf(evs,'hoh',e=>e.phase!=='premiere')||firstOf(evs,'hoh');
    const hohIndex=W.hoh?allHistory.indexOf(W.hoh):-1;
    W.hohId=W.hoh?.winnerId||null;
    W.hohComp=W.hoh?.competition?.name||W.hoh?.competition?.label||'';
    W.den=firstOf(evs,'den-of-temptation');
    W.tempComp=firstOf(evs,'temptation-competition');
    W.tree=firstOf(evs,'tree-power');
    W.noms=firstOf(evs,'nominations');
    W.selfEvict=firstOf(evs,'self-eviction');
    W.replNom=firstOf(evs,'replacement-nomination');
    W.ring=firstOf(evs,'ring-replacement');
    W.povPick=firstOf(evs,'pov-players');
    W.pov=firstOf(evs,'pov');
    W.povComp=W.pov?.competition?.name||W.pov?.competition?.label||'';
    W.veto=firstOf(evs,'veto-ceremony');
    W.evict=firstOf(evs,'eviction',std);
    W.hex=firstOf(evs,'halting-hex');
    W.battle=firstOf(evs,'battleback-return');
    W.entry=firstOf(evs,'houseguest-entry');
    W.bracelets=firstOf(evs,'friendship-bracelets');
    W.hitRoad=firstOf(evs,'hit-the-road');
    W.firstPress=firstOf(evs,'temptation-25000');
    // Season-wide facts the house can know about (read-only): the Halting Hex, Battle Back, who entered the Temptation Competition.
    W.hexDen=allHistory.find(e=>e.type==='den-of-temptation'&&e.powerId==='halting-hex')||null;
    W.hexUsedBefore=allHistory.some(e=>e.type==='halting-hex'&&Number.isFinite(e.week)&&e.week<week);
    W.battleEv=allHistory.find(e=>e.type==='battleback-return')||null;
    W.denAny=allHistory.filter(e=>e.type==='den-of-temptation'&&Number.isFinite(e.week)&&e.week<=week);
    W.tempEntrants=(W.tempComp&&W.tempComp.participants)||[];
    // The eviction (or cancelled eviction) right before this week's HOH: last Thursday's live show.
    let prev=null,prevHex=null;
    for(let i=hohIndex-1;i>=0;i--){const e=allHistory[i];if(e.type==='eviction'&&!prev)prev=e;if(e.type==='halting-hex'&&!prev&&!prevHex)prevHex=e;if(prev||prevHex)break;}
    W.prevEvict=prev;W.prevHex=prevHex;
    return W;
  }
  const DAY_INDEX=d=>DAYS.indexOf(d);
  function atLeast(day,min,dayX,minX){const a=DAY_INDEX(day),b=DAY_INDEX(dayX);return a>b||(a===b&&min>=minX);}
  const T=(h,m=0)=>h*60+m;
  // Moments in the week (BBT) when information becomes common knowledge in the house.
  // Weekly rhythm: HOH Thursday night; Temptation Competition (weeks 5-7) Friday afternoon, before the Friday-night nominations;
  // Veto players picked Saturday afternoon, Veto played Saturday night; Veto ceremony Monday afternoon; live eviction Thursday.
  const MOMENT={tempCompDone:['Friday',T(16,45)],nomsDone:['Friday',T(20,20)],selfEvict:['Friday',T(21,15)],replDone:['Friday',T(22,10)],povDraw:['Saturday',T(15,35)],povDone:['Saturday',T(22,5)],vetoDone:['Monday',T(15,40)]};
  const reached=(day,min,k)=>atLeast(day,min,MOMENT[k][0],MOMENT[k][1]);

  function makeCtx(s,W,anchor,day,minute){
    const snap=(W.hoh?.snapshot)||anchor?.snapshot||{houseguests:s.houseguests};
    const base=snap.houseguests||s.houseguests;
    const hgById=id=>s.houseguests.find(p=>p.id===id)||null;
    let activeIds=base.filter(h=>h.active).map(h=>h.id);
    const c={s,W,day,minute,week:W.week};
    if(W.selfEvict&&reached(day,minute,'selfEvict'))activeIds=activeIds.filter(id=>id!==W.selfEvict.selfEvictedId);
    c.activeIds=activeIds;c.active=activeIds.map(hgById).filter(Boolean);
    c.count=c.active.length;
    c.hoh=hgById(W.hohId);
    let nomIds=[];
    if(reached(day,minute,'nomsDone')&&W.noms)nomIds=(W.noms.nomineeIds||[]).slice();
    if(W.replNom&&reached(day,minute,'replDone'))nomIds=(W.replNom.nomineeIds||[]).slice();
    c.vetoDone=!!W.veto&&reached(day,minute,'vetoDone');
    if(c.vetoDone)nomIds=(W.veto.data?.finalNomineeIds||W.veto.snapshot?.nominees||nomIds).slice();
    c.nomIds=nomIds.filter(id=>activeIds.includes(id));
    c.noms=c.nomIds.map(hgById).filter(Boolean);
    c.hasNoms=c.noms.length>0;
    c.tempCompDone=!!W.tempComp&&reached(day,minute,'tempCompDone');
    c.povPlayersKnown=!!W.povPick&&reached(day,minute,'povDraw');
    c.povPlayers=c.povPlayersKnown?(W.povPick.povPlayers||[]).map(hgById).filter(Boolean):[];
    c.povDone=!!W.pov&&reached(day,minute,'povDone');
    c.pov=c.povDone?hgById(W.pov.winnerId):null;
    c.vetoUsed=c.vetoDone?!!W.veto.vetoUsed:null;
    c.willUse=!!(W.veto&&W.veto.vetoUsed);          // what the simulator actually decided; only used to keep foreshadowing consistent
    c.povOnBlock=!!(c.pov&&c.noms.some(n=>n.id===c.pov.id));
    c.saved=c.vetoDone&&W.veto.savedId?hgById(W.veto.savedId):null;
    c.repl=c.vetoDone&&W.veto.replacementId?hgById(W.veto.replacementId):null;
    c.selfEvicted=W.selfEvict&&reached(day,minute,'selfEvict')?hgById(W.selfEvict.selfEvictedId):null;
    c.prevOut=W.prevEvict?hgById(W.prevEvict.evictedId):null;
    c.prevVotes=W.prevEvict?.votes||[];
    c.prevHexUser=W.prevHex?hgById(W.prevHex.winnerId):null;
    c.toads=(W.den&&W.den.powerId==='ring'&&atLeast(day,minute,'Friday',T(11,0)))?(W.den.curseIds||[]).map(hgById).filter(h=>h&&activeIds.includes(h.id)):[];
    c.tempWinner=c.tempCompDone?hgById(W.tempComp.winnerId):null;
    c.tempLoser=c.tempCompDone?hgById(W.tempComp.loserId):null;
    c.returnee=W.battle?hgById(W.battle.winnerId):null;
    const votes=(W.evict&&W.evict.votes)||[];
    c.voteOf=id=>{const v=votes.find(x=>x.voterId===id);return v?hgById(v.targetId):null;};
    c.hasEviction=!!W.evict&&!W.hex;
    c.backdoorTarget=W.noms?.backdoorTargetId?hgById(W.noms.backdoorTargetId):null;
    // The Halting Hex is usable from the Week 3 Den until its Week 6 expiry; the house learns what it unlocks when the Temptation Competition starts.
    const hx=W.hexDen;
    c.hexActive=!!(hx&&W.week>=hx.week&&W.week<=hx.week+3&&!W.hexUsedBefore&&activeIds.includes(hx.winnerId)&&(W.week>hx.week||atLeast(day,minute,'Friday',T(15,0))));
    c.hexHolder=c.hexActive?hgById(hx.winnerId):null;
    c.hexKnown=c.hexActive&&W.week>=hx.week+2;
    c.hexLast=c.hexActive&&W.week===hx.week+3;
    c.tempEnts=(W.tempEntrants||[]).map(hgById).filter(h=>h&&activeIds.includes(h.id));
    c.tempNon=c.active.filter(h=>h.id!==W.hohId&&!c.tempEnts.some(e=>e.id===h.id));
    c.tempWeek=!!W.tempComp;
    // Battle Back: before the fourth eviction it is only speculation; afterwards the returnee is a fact of life in the house.
    c.battleComing=!!W.battleEv&&W.week<4;
    c.denToday=W.den&&(W.den.week===W.week)?W.den:null;
    c.treeWeek=W.week>=8&&W.week<=10;
    c.hohNoms=(W.noms?.hohNomineeIds||[]).map(hgById).filter(Boolean);
    c.alliances=(s.alliances||[]).concat(s.feedAlliances||[]).filter(a=>a.active!==false&&(!a.formedWeek||W.week>=a.formedWeek)).map(a=>({a,members:(a.memberIds||[]).filter(id=>activeIds.includes(id)).map(hgById).filter(Boolean)})).filter(x=>x.members.length>=3||(x.members.length>=2&&!a_feed(x.a)));
    return c;
  }

  /* ---------- small-talk backstory: seeded per houseguest so it never contradicts itself ---------- */
  // Grammar of every field is fixed so scenes can drop it into a sentence:
  //   famrole "I'm {famrole}"   sib "my {…}"      house "I grew up in {house}"   kid "I {kid} as a kid"
  //   fear "my biggest fear is {fear}"   dream "I want to {dream}"   embar "I once {embar}"
  //   regret "my biggest regret is {regret}"   love "Honestly, {love}"   talent "Fun fact: {talent}"
  //   peeve "I can't stand {peeve}"   comfort "my comfort food is {comfort}"   proud "I'm proud of {proud}"
  const BIOS=new WeakMap();   // outside the saved game state on purpose
  const POOLS={
    fam:[['the oldest of three','my little brother'],['an only child','my cousin, who is basically my brother'],['the baby of four','my oldest sister'],['the middle kid of five','my younger sister'],['one of twins','my twin'],['the youngest of two','my big brother'],['the oldest of four','my youngest sister'],['the second of three','my older brother']],
    house:['a loud house full of cousins','a quiet house where I spent a lot of time alone','a house where dinner at six was not optional','a house that always smelled like my grandma\'s cooking','a house with way too many pets','a house where everybody argued and nobody stayed mad','a house with one bathroom and six people'],
    kid:['built forts in the backyard until it got dark','put on full shows for my family','memorized every song on the radio','collected rocks and gave them names','played pretend sports in the driveway','was obsessed with baking','took apart every remote control in the house','climbed everything I was told not to climb'],
    fear:['being forgotten','letting my family down','ending up alone','being average','disappointing the people who believed in me','being the reason a team loses','looking back and wishing I had tried harder','heights, which I will deny on camera'],
    dream:['open my own place someday','take my mom on a real vacation','buy my parents a house','write a book','travel for a full year without a plan','start a business with my best friend','finally learn to swim properly','be the person my little cousins brag about'],
    embar:['walked into the wrong classroom and stayed for a whole week','called my teacher "mom" in front of everybody','fell off the stage at my own recital','waved at someone who was waving at the person behind me, three separate times','sent a text about my boss to my boss','got locked out of the house in a towel','laughed so hard at a funeral that I had to leave','introduced myself to the same person four times in one night'],
    regret:['letting a good friendship fade','being too proud to say sorry','not taking a chance when I had one','not calling home more','giving up on something I was good at','trusting the wrong person with something big'],
    love:['my last relationship ended because we wanted different things','I\'ve been burned by someone I trusted completely','I\'ve never had a really serious relationship, and I\'m picky about it','my ex still texts me on my birthday, and I never know what to do with that','I fall too fast and then act surprised when it hurts','I\'ve been the friend people tell their problems to, and never the one they pick'],
    talent:['I can wiggle my ears independently','I can solve a Rubik\'s cube in under two minutes','I can do a scary good impression of a news anchor','I can fall asleep anywhere in about ninety seconds','I can name every state capital in order','I can burp the first line of the alphabet'],
    peeve:['people who chew with their mouth open','wet towels on the bed','people who talk during movies','anyone who says "no offense" right before being offensive','slow walkers in a hallway','a sink full of dishes'],
    comfort:['mac and cheese from a box','my grandma\'s soup','a really greasy breakfast sandwich','cold pizza at midnight','plain buttered noodles','anything with melted cheese'],
    proud:['being the first one in my family to go this far from home','how hard I\'ve worked to get here','never quitting when it got ugly','raising myself up a little','how I show up for my friends']
  };
  const FAMILY_WORDS=/\b(brother|sister|sibling|twin|only child|mom|dad|mother|father|parent|grandm|grandp|raised)/i;
  function bioFor(s,p){
    let cache=BIOS.get(s);if(!cache){cache={};BIOS.set(s,cache);}
    if(cache[p.id])return cache[p.id];
    const salt=s.season?.name||'';
    const idx=(f,n)=>hashStr(`${p.id}|${f}|${salt}`)%n;
    const names=[p.firstName,p.lastName,p.displayName].filter(Boolean).map(x=>x.toLowerCase()).filter(x=>x.length>2);
    const pr=notes(s);const mine=[];
    [pr.backstories,pr.priorRelationships,pr.personalities].forEach(t=>sentences(t).forEach(sn=>{const l=sn.toLowerCase();if(names.some(n=>l.includes(n)))mine.push(sn);}));
    const famKnown=FAMILY_WORDS.test(mine.join(' '));          // the user already wrote something about this person's family: stay generic
    const f=POOLS.fam[idx('fam',POOLS.fam.length)];
    const b={famrole:famKnown?'from a close family':f[0],sib:famKnown?'my family':f[1],house:famKnown?'a family that is a lot':POOLS.house[idx('house',POOLS.house.length)]};
    ['kid','fear','dream','embar','regret','love','talent','peeve','comfort','proud'].forEach(k=>{b[k]=POOLS[k][idx(k,POOLS[k].length)];});
    // A birthday during the season for a few houseguests (deterministic).
    b.bdayWeek=hashStr(`${p.id}|bday|${salt}`)%7===0?2+hashStr(`${p.id}|bw|${salt}`)%10:null;
    return cache[p.id]=b;
  }

  /* ---------- feed memory: who has talked, how deep, who is upset with whom ---------- */
  // Lives only inside the feed generator (U). It is never written to the saved game.
  const pairKey=(a,b)=>[a.id,b.id].sort().join('|');
  const STRONG_TYPES=['Best Friends','Family','Bromance','Showmance','Close Friends','Allies','Mentor / Mentee','Secret Pair'];
  function bondOf(U,a,b){
    const k=pairKey(a,b);
    if(U.bond[k])return U.bond[k];
    const s=U.s,t=tone(s,a,b),r1=rel(s,a,b),r2=rel(s,b,a);
    const strong=[r1.type,r2.type].some(x=>STRONG_TYPES.includes(x));
    const fr=((r1.friendship||50)+(r2.friendship||50))/2;
    // People the simulator already has as close friends start further along; nobody is promoted beyond it.
    const depth=strong?2:(t==='close'?(fr>=80?2:1):(t==='tense'?0:(fr>=62?1:0)));
    return U.bond[k]={n:0,warm:0,tension:0,depth,flirt:0,t0:t,over:null,last:-1,grew:false,fell:false};
  }
  function peekBond(U,a,b){return U.bond[pairKey(a,b)]||bondOf(U,a,b);}
  const ftone=(U,a,b)=>peekBond(U,a,b).over||tone(U.s,a,b);
  const FRIENDLY_KINDS=new Set(['social','fun','emotional','flirt','gossip','personal']);

  function noteScene(U,c,hit){
    const P=hit.P,list=P.list||[];
    const scs=[hit.sc,...((hit.r&&hit.r.chained)||[])];
    const small=list.length<=4;
    const stamp=c._abs;
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const bd=bondOf(U,list[i],list[j]);bd.n+=(small?1:.25)*scs.length;bd.last=stamp;
      scs.forEach(sc=>{if(FRIENDLY_KINDS.has(sc.kind)&&!(sc.fx&&sc.fx.tense))bd.warm+=small?.5:.1;});
    }
    scs.forEach(sc=>{
      const fx=sc.fx||{};
      const pairs=[];
      const who=fx.who||'AB';
      if(who==='all'){for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++)pairs.push([list[i],list[j]]);}
      else{const rs=who.split('').map(r=>P[r]).filter(Boolean);for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++)pairs.push([rs[i],rs[j]]);}
      const mult=who==='all'&&list.length>4?.35:1;
      pairs.forEach(([a,b])=>{
        const bd=bondOf(U,a,b);
        if(fx.warm)bd.warm+=fx.warm*mult;
        if(fx.tense)bd.tension+=fx.tense*mult;
        if(fx.heal){bd.tension=Math.max(0,bd.tension-fx.heal);if(fx.heal>=1.5)U.threads.forEach(t=>{if(t.open&&(t.type==='argument'||t.type==='rumor')&&((t.a===a.id&&t.b===b.id)||(t.a===b.id&&t.b===a.id)))t.open=false;});}
        if(fx.flirt)bd.flirt+=fx.flirt;
        if(fx.depth!=null)bd.depth=Math.max(bd.depth,fx.depth+1);
        if(bd.tension>=3.2){bd.fellEver=true;}
        if(bd.tension>=3.2&&!bd.fell){bd.fell=true;bd.over='tense';}
        if(bd.fell&&bd.tension<.8){bd.fell=false;bd.over=bd.grew?'close':null;}
        if(!bd.grew&&!bd.fell&&bd.t0!=='close'&&bd.n>=4&&bd.warm>=3&&bd.tension<1&&bd.depth>=2)bd.grew=true;
        if(bd.grew&&!bd.fell)bd.over='close';
      });
      if(sc.marks&&P.A&&P.B){const bd=bondOf(U,P.A,P.B);if(sc.marks==='grew')bd.grewShown=true;if(sc.marks==='fell')bd.fellShown=true;}
      if(sc.makes&&P[sc.makes.a||'A']&&P[sc.makes.b||'B']){
        const label=fill(sc.makes.label,(hit.r&&hit.r.tok)||{});
        if(label)U.threads.push({type:sc.makes.type,a:P[sc.makes.a||'A'].id,b:P[sc.makes.b||'B'].id,x:sc.makes.x&&P[sc.makes.x]?P[sc.makes.x].id:(P.X?P.X.id:null),label,abs:stamp,open:true,sc:sc.family});
      }
      if(hit.thread&&sc.resolves)hit.thread.open=false;
      if(hit.thread&&sc.escalates)hit.thread.esc=(hit.thread.esc||0)+1;
    });
  }
  function openThreads(U,c,type){
    return U.threads.filter(t=>t.open&&t.type===type&&c._abs-t.abs>=240&&c._abs-t.abs<=6*1440);
  }
  // Tension fades a little each day; old threads quietly close.
  function newDay(U){
    U.dayN++;
    Object.values(U.bond).forEach(b=>{b.tension=b.tension>.3?b.tension*.82:0;if(b.fell&&b.tension<.8){b.fell=false;b.over=b.grew?'close':null;}});
    U.threads.forEach(t=>{if(t.open&&U.dayN*1440-t.abs>6*1440)t.open=false;});
  }

  /* ---------- after the season: what the feeds learned is written back to the relationships ---------- */
  // Runs once, AFTER every competition, nomination, vote and jury decision has been simulated, so no result can change.
  // Only existing numeric ratings move, by small clamped amounts, equally in both directions. Types and alliances are never touched.
  const WB_KEYS=['friendship','trust','loyalty','respect','rivalry','attraction'];
  function applyFeedback(s,U){
    if(!s.relationships)return [];
    const cap=(v,m)=>Math.max(-m,Math.min(m,v));
    const changes=[];
    Object.keys(U.bond).forEach(k=>{
      const bd=U.bond[k];if(bd.n<2)return;
      const [aId,bId]=k.split('|');
      const ab=s.relationships?.[aId]?.[bId],ba=s.relationships?.[bId]?.[aId];
      if(!ab||!ba||WB_KEYS.some(x=>typeof ab[x]!=='number'||typeof ba[x]!=='number'))return;
      const d={friendship:0,trust:0,loyalty:0,respect:0,rivalry:0,attraction:0};
      const w=Math.min(bd.warm,10);
      d.friendship+=Math.min(3,w*.35);d.trust+=Math.min(2,w*.2);
      if(bd.grew){d.friendship+=2;d.trust+=2;d.respect+=1;}
      if(bd.fellEver){
        const open=bd.fell?1.5:.5;         // a fight that was never repaired hurts more than one that was made up
        d.friendship-=4*open;d.trust-=5*open;d.rivalry+=5*open;d.loyalty-=1.5*open;
      }
      const supported=ab.attraction>=25||ba.attraction>=25||ab.type==='Showmance'||ba.type==='Showmance';
      if(bd.flirt>0&&supported)d.attraction+=Math.min(4,bd.flirt*1.5);
      const out={};let any=false;
      WB_KEYS.forEach(x=>{
        const dv=Math.round(cap(d[x],8));if(!dv)return;
        [ab,ba].forEach(r=>{r[x]=Math.max(0,Math.min(100,r[x]+dv));});
        out[x]=dv;any=true;
      });
      if(any)changes.push({a:aId,b:bId,delta:out});
    });
    return changes;
  }

  /* ---------- scene machinery ---------- */
  const SCENES=[];
  // S(id, kind, pairing-mode, locations, options, lines). Each line is [role, "variant one // variant two"].
  function S(id,kind,pair,loc,opt,lines){SCENES.push(Object.assign({id,family:id.replace(/-[bc]$/,''),kind,pair,loc,lines},opt||{}));}
  const any=()=>true;
  const late=c=>c.minute>=T(22);

  /* ===== everyday life: kitchen, pool, hammock, gym ===== */
  S('breakfast','social','any',['Kitchen'],{when:c=>c.minute<T(12)},[
    ['A','Is there any coffee left or did somebody kill the pot again? // Please tell me somebody made coffee. // Who finished the eggs? Be honest.'],
    ['B','I just made a fresh pot, you\'re welcome. // Last cup went to me, sorry. I can make more though. // Not me. I woke up ten minutes ago.'],
    ['A','You\'re an angel. I am not a person until the second cup. // See, this is why you\'re my favorite before noon.'],
    ['B','I slept horribly. Somebody was snoring and I\'m not naming names. // The AC was blowing right on my head all night.'],
    ['A','Oh my god, I thought that was thunder. // Ha, I\'m not naming names either, but the walls were shaking.'],
    ['B','We should make a big breakfast for everybody. Eggs, toast, whatever\'s left. // Pancakes. Is there even mix in the pantry?'],
    ['A','If there\'s mix I\'m in. If not it\'s toast and we pretend it\'s fancy. // Okay, you crack the eggs, I\'ll find a pan that isn\'t disgusting.'],
    ['B','Deal. And nobody touches the good cheese until I say so.']
  ]);
  S('pool-lounging','social','any',['Backyard — Pool','Backyard — Lounge chairs'],{when:c=>c.minute>=T(11)&&c.minute<T(19)},[
    ['A','I could stay out here all day. This is the only time I feel like I\'m on vacation. // Okay, this sun is the best thing that\'s happened to me all week.'],
    ['B','Don\'t jinx it, they\'re going to drag us inside for something. // Put sunscreen on, you\'re already pink.'],
    ['A','I did! It\'s the wrong sunscreen, I think. It smells like coconut and regret.'],
    ['B','Ha! Hand it over, I\'ll do your back. // Honestly the worst part about this place is not knowing what time it is.'],
    ['A','Right? I\'ve lost track of what day it even is. // I swear I\'ve been here a month and it\'s been, what, a couple weeks?'],
    ['B','If you had to pick one food to eat for the rest of the game, what is it? // Okay, game: what\'s the first thing you\'re eating when you walk out of here?'],
    ['A','Cheeseburger. Fries. The greasiest, nastiest diner burger. No contest. // A giant pizza. Whole thing. I will not share.'],
    ['B','See, I\'d go breakfast. Pancakes, bacon, the whole thing. // Mine\'s tacos. Like, forty tacos.'],
    ['A','Stop, now I\'m starving and we have, like, rice.']
  ]);
  S('hammock-talk','emotional','close',['Backyard — Hammock'],{when:c=>c.minute>=T(18)},[
    ['A','Can I tell you something? This is the first time all day I feel like I can breathe. // Is it weird that I like it more out here at night than the daytime?'],
    ['B','Not weird at all. It\'s the only place nobody\'s listening for a second. // Honestly same. Inside, somebody\'s always whispering about something.'],
    ['A','I keep thinking about how fast this goes. Like, one minute we\'re all strangers and now I can\'t imagine this house without you. // I just keep wondering what everybody back home thinks of us right now.'],
    ['B','Don\'t go there, you\'ll make yourself crazy. // Same, and I try not to think about it.'],
    ['A','I know. I just miss normal stuff. Real coffee, my own bed, being able to text somebody. // I miss people who aren\'t analyzing every word I say.'],
    ['B','Me too. That\'s why I like being around you, you actually talk to me like a person. // Well, you\'ve got me. For whatever that\'s worth in here.'],
    ['A','It\'s worth a lot. Seriously. // Okay, now I\'m going to cry on a hammock. Great.'],
    ['B','Come here. We\'re fine. We\'re okay.']
  ]);
  S('gym-workout','fun','any',['Backyard — Gym'],{when:c=>c.minute>=T(9)&&c.minute<T(21)},[
    ['A','Spot me? I\'m trying to hit a number today. // I\'m ten minutes in and I already want to quit.'],
    ['B','Go. I\'ve got you. Don\'t let it drop on your face, I can\'t explain that to production. // Okay, but if I\'m spotting you, you\'re spotting me after.'],
    ['A','That\'s ridiculous. Why is this so heavy? Did they swap the plates? // Come on, one more... one more... okay no, take it, take it!'],
    ['B','Ha! Weak. // Okay, that was actually a lot. Nice job.'],
    ['A','I\'m going to feel this tomorrow. And the day after. // I need a smoothie. Is there anything in this house that\'s a smoothie?'],
    ['B','Peanut butter and a banana. That\'s your smoothie. // I\'ll make you something disgusting with protein powder.'],
    ['A','Honestly, we have to work out more. It makes the day go by and I stop spinning. // Honestly it\'s the only thing keeping me sane in here.']
  ]);
  S('late-snack','social','any',['Kitchen'],{when:late},[
    ['A','Are you really eating cereal at midnight? // I can\'t sleep. I\'ve been staring at the ceiling for an hour.'],
    ['B','It\'s not midnight, it\'s... okay it\'s midnight. // Same. My brain just won\'t quit tonight.'],
    ['A','Pour me a bowl too. Don\'t be stingy with the milk. // I\'ll take whatever you\'re having. Nobody\'s watching. Except everybody.'],
    ['B','Ha, right. Hi, America. We\'re eating Frosted Flakes. // Don\'t say it, they\'re always listening.'],
    ['A','Honestly I kind of like it this late. It\'s quiet and nobody\'s playing the game. // It\'s the only part of the day I don\'t feel watched.'],
    ['B','Until somebody walks in and asks what we\'re whispering about. // Okay, finish up, I\'m wiped. We\'ll talk tomorrow.'],
    ['A','Night. Don\'t let the bed bugs... wait, are there bed bugs? // Night. Try to actually sleep this time.']
  ]);
  S('missing-home','emotional','any',['Bedroom','Backyard — Lounge chairs','Living Room'],{when:any},[
    ['A','Do you ever just stop and think, like, what am I even doing here? // I had a moment in the shower today. Just out of nowhere.'],
    ['B','Every single day. Usually around four in the afternoon. // Oh, I have those constantly. Nobody tells you how weird the quiet is.'],
    ['A','I miss my phone. I miss my own food. I miss normal conversation where nobody\'s reading into it. // I miss the dumbest stuff. Like grocery shopping. Isn\'t that insane?'],
    ['B','That\'s not insane, I miss driving. Just getting in the car and going nowhere. // I miss sleeping through the night, honestly.'],
    ['A','Okay, but do you think it\'s worth it? // I think about the money and then I think about my bed and I go back and forth.'],
    ['B','It\'s worth it. We\'re going to be saying we did this for the rest of our lives. // Some days, yeah. Today, yes. Ask me tomorrow.'],
    ['A','Thanks for listening. I mean it. // Okay, I feel better. Don\'t tell anybody I was weepy.'],
    ['B','Your secret\'s safe. // Weepy club, you\'re in good company.']
  ]);
  S('show-talk','fun','any',['Living Room','Backyard — Lounge chairs'],{when:any},[
    ['A','Okay, settle something. What\'s the best show of all time? // Okay, random: what\'s something you binge when you\'re stressed?'],
    ['B','Easy. I\'ve watched it, like, four times start to finish. I\'m not even embarrassed. // That\'s a trick question. I rewatch the same comfort show every time.'],
    ['A','I knew it. You\'ve got that face. // That\'s so you. I\'d never have guessed.'],
    ['B','Don\'t judge me. What\'s yours? // Okay, your turn. And don\'t say something pretentious.'],
    ['A','I like reality TV. Which, yes, I know. We\'re in it. // Cooking competitions. I know it\'s weird, but I could watch it all day.'],
    ['B','Of course you do. It\'s why you\'re good at this. // See, now I want to make something just to prove I can.'],
    ['A','We should plan a movie night when this is done. Whoever wins pays. // Okay, when we\'re out, we watch it together. Deal?'],
    ['B','Deal. Whoever cries first buys the popcorn.']
  ]);
  S('chores','drama','tense',['Kitchen','Living Room'],{when:any},[
    ['A','So are the dishes just going to magically do themselves? // Can we talk about the sink? It\'s been like this since yesterday.'],
    ['B','I did them this morning. Check who\'s using all the pans. // Why are you looking at me? I\'m not the only one who lives here.'],
    ['A','I\'m not saying it\'s you. I\'m saying it\'s a pattern. // Okay, I wasn\'t accusing, I was just saying.'],
    ['B','It sounded like you were accusing. Everybody\'s on edge, and I\'m not your maid. // Everyone\'s so sensitive today. I\'ll do them, fine.'],
    ['A','Nobody said you\'re my maid. I\'m just tired of cleaning up after other people. // Look, I\'m sorry. It\'s been a long week.'],
    ['B','I\'m tired too. We\'re all going crazy in here. // Fine. Let\'s just do them together and stop snapping.'],
    ['A','Okay. Truce. I\'ll wash, you dry. // Yeah, sorry. It\'s not even about the dishes.']
  ]);
  S('card-game','fun','crowd',['Living Room','Backyard — Patio'],{size:[4,9],autoChorus:true,cluster:true,fx:{who:'all',warm:.3},when:c=>c.minute>=T(14)&&c.count>=4},[
    ['A','Okay, who\'s in? Loser has to do the dishes tonight. // Somebody deal, I\'m getting my revenge.'],
    ['B','Dealing! Nobody look at my cards. // You say that every time and then you lose.'],
    ['C','I don\'t even know the rules, can somebody explain it again? // I\'m in. I will absolutely cheat, just so we\'re clear.'],
    ['A','That\'s not how you play. You can\'t do that. // You\'re kidding. That\'s the third round in a row!'],
    ['B','Rules are rules. // Hey, I called it. Pay up.'],
    ['C','This game is rigged, I\'m convinced. // Okay, I\'m done. You two are scary at this.'],
    ['A','One more round. Winner takes all. // Fine, one more. Loser gets the top bunk.'],
    ['B','Oh, you\'re on. // You\'re going down.'],
    ['C','Somebody get snacks. If I\'m losing, I\'m eating.']
  ]);
  S('pool-group','social','crowd',['Backyard — Pool'],{size:[6,11],autoChorus:true,cluster:true,fx:{who:'all',warm:.3},when:c=>c.minute>=T(11)&&c.minute<T(19)&&c.count>=4},[
    ['A','Okay, everybody in. Nobody\'s allowed to sit on the edge. // Who\'s getting in? Don\'t be boring.'],
    ['B','The water\'s freezing! You said it was warm! // Hold on, I\'m getting in slow. Don\'t splash me.'],
    ['C','Cannonball! Watch out! // Somebody push him in already.'],
    ['A','You have no mercy! I\'m going to get you back! // My hair! I just did my hair!'],
    ['B','Ha, that\'s exactly what you get. // Don\'t cry about it, it\'s water.'],
    ['C','Okay, new rule: nobody talks about the game for one hour. Pool rules. // Seriously though, can we agree on no game talk out here?'],
    ['A','I\'m okay with that. My brain needs a break. // Fine, but if somebody starts whispering, we\'re all going to know.'],
    ['B','Pinky promise. First one to talk game gets thrown in.']
  ]);
  S('group-dinner','social','crowd',['Kitchen','Backyard — Patio'],{size:[7,13],autoChorus:true,fx:{who:'all',warm:.3},when:c=>c.minute>=T(17,30)&&c.minute<T(21)&&c.count>=4},[
    ['A','Dinner is ready! Everybody grab a plate. // Okay, I tried. It\'s not pretty but it\'s hot.'],
    ['B','It smells amazing. What is it? // Wait, is that real seasoning? Where did you find that?'],
    ['C','Don\'t ask questions, just eat. // I\'ll take a double. I haven\'t eaten since breakfast.'],
    ['A','I added a little bit of everything we had. Don\'t ask what. // It\'s mostly rice and hope.'],
    ['B','Honestly, this is better than anything I\'d make at home. // That\'s the best thing I\'ve eaten all week. Marry me.'],
    ['C','Somebody\'s on dish duty. Not it. // Ten dollars says nobody washes this pot until tomorrow.'],
    ['A','I cooked. I\'m exempt. // Fine, I\'ll do it. But you owe me.'],
    ['B','Deal. Now somebody turn on music, I need a vibe.']
  ]);
  S('goofing-around','fun','close',['Living Room','Backyard — Patio','Kitchen'],{when:any},[
    ['A','Okay, I have an idea and you\'re not allowed to say no. // Do you want to see something stupid I\'ve been practicing?'],
    ['B','That is the scariest sentence I\'ve ever heard. // Oh no. Go ahead.'],
    ['A','Impression of everybody in the house. Starting with the way they walk in the kitchen. // Okay, ready? Watch.'],
    ['B','Stop! That\'s so accurate! Do the one with the hair flip! // Oh my god, that\'s exactly how they do it. I can\'t.'],
    ['A','I\'m not even trying. This place gives me material for years. // Ha! You should see me when I do the diary room voice.'],
    ['B','Do that one. Please. // We\'re going to get in trouble for this.'],
    ['A','Worth it. // If we\'re getting in trouble, I want a camera on us.']
  ]);
  S('getting-to-know','personal','deep',['Backyard — Patio','Living Room','Kitchen'],{lvl:0,fx:{depth:0,warm:.8},when:c=>c.week<=6||c.count>=10},[
    ['A','Okay, we\'ve been in here and I realized I don\'t know anything real about you. // Tell me something about you that has nothing to do with this game.'],
    ['B','Wow, put me on the spot. Uh... I\'m a morning person, which is apparently a crime in here. // Okay, I hate cilantro. Like, to a medical degree.'],
    ['A','That\'s a crime, yes. // Ha, I could have guessed. You make a face every time somebody makes tacos.'],
    ['B','Your turn. Something nobody knows. // What about you? Don\'t say you\'re boring.'],
    ['A','I\'m terrified of birds. Not scared of them, terrified. // I\'m weirdly good at parallel parking. That\'s my whole party trick.'],
    ['B','Okay, that\'s hilarious. We\'re going to be great friends. // I\'m actually impressed. That\'s a real skill.'],
    ['A','See? Now I feel like we know each other.']
  ]);
  S('bedroom-night','emotional','close',['Bedroom'],{when:late},[
    ['A','Are you awake? I can\'t sleep. // Psst. Are you up?'],
    ['B','Yeah. What\'s up? // Barely. What time is it?'],
    ['A','Late. I just keep replaying today in my head. // I don\'t know, I just didn\'t want to be alone with my thoughts.'],
    ['B','Same. It\'s the worst part of the day. // Come on, sit. We\'ll talk until we\'re sleepy.'],
    ['A','Do you ever feel like everybody in here is being fake? // Do you ever wonder if anyone in here is actually being real with us?'],
    ['B','Sometimes. But not you. You\'re the one person I don\'t doubt. // All the time. Which is why I\'m glad we\'re talking.'],
    ['A','Thanks. That means a lot. // Okay. I think I can sleep now.'],
    ['B','Good. Night. We\'ll figure it out in the morning.']
  ]);
  S('hot-tub','social','any',['Backyard — Hot Tub'],{when:c=>c.minute>=T(19)},[
    ['A','This might be the best part of the day. // I\'m never getting out of this thing.'],
    ['B','I know. It\'s like my reset button. // Don\'t say that, they\'ll turn it off to make us miserable.'],
    ['A','You think they would? That\'d be so cruel. // Honestly, that\'s probably the next twist.'],
    ['B','Anything\'s possible. Never mind, I\'m too relaxed for this. // Let\'s just enjoy it. We\'re on borrowed time.'],
    ['A','Agreed. No game talk. Just bubbles. // Fine. Just ten minutes. Deal.']
  ]);
  S('topic-chat','social','any',['Backyard — Patio','Kitchen','Living Room'],{when:c=>topicsFrom(c.s).length>0},[
    ['A','Okay, completely random, but I keep thinking about {topic}. // Can we talk about {topic} for a second? I need a break from everything else.'],
    ['B','Ha, where did that come from? // Honestly yes. Please. I\'ll take literally any other conversation.'],
    ['A','I don\'t know, it just popped in my head. I\'d love to get back into it when I get out. // It\'s one of the things I miss most.'],
    ['B','Same. You should tell me everything about it. // I didn\'t know you were into that. Now I need to hear more.'],
    ['A','It\'s a long story. // I could talk about it for hours, so stop me if I do.'],
    ['B','We\'ve got time. Nobody\'s going anywhere. // Go. I\'m listening.']
  ]);
  S('interest-chat','social','any',['Backyard — Patio','Kitchen','Living Room'],{when:any,pairInterest:true},[
    ['B','Wait, so how did you get into {interest}? // Okay, I have to ask about {interest}, I\'m obsessed that you\'re into it.'],
    ['A','Honestly, I just fell into it and never stopped. // Oh, that\'s a whole story. I started super young.'],
    ['B','That\'s so cool. I wish I had something like that. // Okay, but you have to teach me something.'],
    ['A','Sure. First lesson: don\'t be bad at it. // I\'d love that. It\'s way better when you can share it.'],
    ['B','I\'m a terrible student. You\'ll hate it. // Challenge accepted.'],
    ['A','Ha. We\'ll see. When we get out, you\'re coming with me. // We\'ll see. Tomorrow, 9 a.m., I\'m not kidding.']
  ]);
  S('getting-ready','social','close',['Bathroom','Bedroom'],{when:c=>c.minute<T(13)||(c.minute>=T(17)&&c.minute<T(24))},[
    ['A','How long have you been in front of that mirror? I counted. // Move over, I need the mirror for two minutes.'],
    ['B','It\'s a process. You can\'t rush perfection. // Two minutes? You said that yesterday and I waited forty.'],
    ['A','Is it crazy that I miss having a real hair dryer? This one is a hair-suggestion machine. // Okay, be honest, is this shirt too much?'],
    ['B','That thing is a joke. I\'ve given up. // It\'s a little much. But I kind of love it.'],
    ['A','Put that on my tombstone: she tried. // Okay, I\'m wearing it. Confidence.'],
    ['B','Come on, I\'ll braid it. Sit. // Own it. Nobody\'s judging you except me, and I\'m judging nicely.']
  ]);
  S('laundry','social','any',['Bathroom','Kitchen'],{when:any},[
    ['A','Has anyone seen my gray socks? I had like six pairs and now I have one. // Who keeps stealing my towels? I\'m serious.'],
    ['B','I think the laundry eats them. There\'s a sock black hole in this house. // I\'ll be honest, I might have grabbed one by accident.'],
    ['A','It\'s the only thing I own that matters right now. // I just want a towel that smells like mine.'],
    ['B','Okay, we\'ll do a full sweep. You check the dryer, I\'ll check the bedroom. // Fine. Take mine. Don\'t say I never gave you anything.'],
    ['A','You\'re a hero. A hero of laundry. // This is my lowest moment. Excited about a towel.']
  ]);
  S('dance-party','fun','crowd',['Living Room','Backyard — Patio'],{size:[7,13],autoChorus:true,fx:{who:'all',warm:.3},when:c=>c.minute>=T(16)&&c.count>=5},[
    ['A','Okay, nobody\'s allowed to sit down. We\'re doing a dance party. // Somebody put on something we can move to. I need to burn off this stress.'],
    ['B','I can\'t dance, you know that. // I\'m in, but I\'m not responsible for what my body does.'],
    ['C','Nobody can dance. That\'s the point! // Turn it up! Turn it up!'],
    ['A','Okay, you two, do the thing from earlier! // Oh my god, why are you like this?'],
    ['B','I\'m dying. This is awful and I love it. // Somebody is going to fall and it\'s going to be me.'],
    ['C','Best night of the week. // I need water. I need a nap. I need to do this again tomorrow.']
  ]);
  S('storytime','social','close',['Backyard — Hammock','Bedroom','Kitchen'],{fx:{warm:.6},when:any},[
    ['A','Okay, you have to tell me your most embarrassing story. I\'ll go second. // I\'ll trade you: you tell me your worst date story, I\'ll tell you mine.'],
    ['B','No way. You first. // Oh no. You\'re going to laugh.'],
    ['A','Fine. I once walked into a glass door at a restaurant. In front of everyone. In a suit. // I fell asleep on a first date. In the middle of the meal.'],
    ['B','Stop. I can\'t. That\'s too good. // I\'m crying. That\'s amazing.'],
    ['A','Your turn. Don\'t chicken out. // See? Now you have to match it.'],
    ['B','Okay, okay. Mine is worse. Much worse. // Fine. Give me a second to find one that doesn\'t make me look insane.'],
    ['A','This is the best conversation we\'ve ever had. // I need a camera on this.']
  ]);
  S('prize-dream','emotional','any',['Backyard — Patio','Bedroom','Backyard — Lounge chairs'],{when:c=>c.count<=13},[
    ['A','Do you ever think about what you\'d do with the money? // Be honest, what\'s the first thing you\'d buy with the prize?'],
    ['B','All the time. I\'d pay off everything I owe and then take a very long nap. // Honestly, I\'d probably do something boring and sensible. Then a vacation.'],
    ['A','I\'d take everyone I love on a trip. Like, everyone. // I\'d finally do the thing I\'ve been putting off for years.'],
    ['B','That\'s a good dream. Let\'s keep it alive. // See, now I want to win more.'],
    ['A','Me too. That\'s the problem. // Okay, enough. If I think about it too much, I\'ll jinx it.']
  ]);
  S('snoring','drama','tense',['Bedroom','Kitchen'],{fx:{tense:.5},when:c=>c.minute<T(13)},[
    ['A','I need you to know I didn\'t sleep at all last night. // Okay, I have to bring something up and I need you not to get defensive.'],
    ['B','What did I do? I was asleep! // Defensive about what?'],
    ['A','That\'s the thing. You were asleep and I wasn\'t, because of the noise. // The snoring. It\'s unreal. It\'s like a chainsaw.'],
    ['B','I don\'t snore. That\'s a lie. // You\'re exaggerating. Nobody\'s ever said that.'],
    ['A','Everybody says it. Ask anyone. // I\'m not exaggerating. I recorded it in my head.'],
    ['B','Wow. Okay. Maybe the bed placement is the issue. // Fine. I\'ll sleep on the couch. Happy?'],
    ['A','I\'m not trying to start a fight. I\'m just tired. // I don\'t want the couch, I want earplugs.']
  ]);
  S('would-you-rather','fun','crowd',['Living Room','Backyard — Patio','Backyard — Pool'],{size:[5,10],autoChorus:true,cluster:true,fx:{who:'all',warm:.3},when:c=>c.count>=4&&c.minute>=T(13)},[
    ['A','Okay, game time. Would you rather give up coffee forever or never see the sun again? // Would you rather be locked in the HOH room all week or have the best bed in the house and no say in anything?'],
    ['B','Coffee. Obviously. I\'d choose the sun. I\'m not a monster. // Oh, that\'s so easy. The HOH room. Every time.'],
    ['C','Wait, you\'d give up coffee? You\'re lying. You\'d crack in two days. // That\'s not a real choice. Give us a hard one.'],
    ['A','Hard one: be the first person evicted or the last person to be picked for anything? // Okay, harder: you win a million but nobody from this house ever talks to you again.'],
    ['B','First evicted. At least then I get to go home and sleep. // Do I get a hug first?'],
    ['C','You people are insane. I\'d never take that. // Honestly? Maybe. Don\'t judge me.'],
    ['A','This is the best game. Another one! // Okay, I want to hear everybody\'s answer.']
  ]);
  S('cooking-fail','fun','any',['Kitchen'],{when:c=>c.minute>=T(10)},[
    ['A','Okay, don\'t look at it. // Do you smell that? That smell is my dinner.'],
    ['B','What did you do? Is it smoking? // Oh my god, is it supposed to be that color?'],
    ['A','I followed the recipe in my head, which was a mistake. // I think the oven\'s broken. Or I\'m broken.'],
    ['B','Open a window. Fan it. Hide the evidence. // We can save it. Add cheese. Cheese saves everything.'],
    ['A','Cheese it is. And hot sauce. // You\'re right. Cheese. Quick.'],
    ['B','If we get food poisoning, I\'m blaming you. // Honestly it smells better already.']
  ]);
  S('house-meeting-food','drama','crowd',['Kitchen','Living Room'],{size:[5,10],autoChorus:true,groupTense:true,fx:{tense:.6},when:c=>c.count>=5&&c.minute>=T(10)},[
    ['A','Can we talk about the food? Because somebody ate all of the stuff I was saving. // Okay, who finished the snacks? I\'m not mad. I\'m just disappointed.'],
    ['B','Why does everybody always look at me? // Don\'t look at me. I haven\'t touched anything.'],
    ['C','It\'s a shared kitchen. Calm down. // We\'re all hungry. It\'s a stressful situation.'],
    ['A','I\'m not calm! It\'s a simple rule! If it\'s not yours, don\'t eat it! // I\'m just saying, respect each other\'s food.'],
    ['B','Nobody wrote a rule. // You can\'t put your name on cheese.'],
    ['C','Okay, new system. Everyone puts their name on whatever they want to save. // Fine. We\'ll split everything evenly from now on.'],
    ['A','Thank you. That\'s all I wanted. // Finally. Somebody with sense.']
  ]);
  S('rank-houseguests','fun','close',['Backyard — Hammock','Bedroom','Backyard — Pool'],{x:'liked',when:c=>c.count>=6},[
    ['A','Okay, wild question. Who is the funniest person in this house? // Settle something for me. Who\'s the most likely to cry first on the finale?'],
    ['B','Easy. {X}. No contest. // Oh, {X}. {X} cries at everything.'],
    ['A','Ha! I was going to say {X}. // That\'s so true. I almost said {X} too.'],
    ['B','What about the person who\'d last the longest in a fight? // Next: who\'s the worst at lying?'],
    ['A','Me, honestly. I have no poker face. // Definitely not me. I\'m a vault.'],
    ['B','You\'re horrible at it. It\'s why I trust you. // Please. You can\'t keep a secret to save your life.'],
    ['A','Okay, that\'s fair. And rude. // Alright, that\'s enough. I\'ve been exposed.']
  ]);
  S('sunburn','fun','any',['Backyard — Pool','Backyard — Lounge chairs'],{when:c=>c.minute>=T(12)&&c.minute<T(19)},[
    ['A','Do I look burnt? Be honest. // Don\'t touch my shoulder. Do not touch it.'],
    ['B','You look like a lobster. A very sad lobster. // Whoa. That\'s a bold color for a person.'],
    ['A','I put sunscreen on! I swear! // I\'m going to peel for a week.'],
    ['B','You missed your whole back. // Come inside. I\'ll find aloe, or something that looks like aloe.'],
    ['A','Please. I\'ll be your servant for a day. // I hate this. This is why I\'m an indoor person.']
  ]);
  S('proud-of-us','emotional','close',['Bedroom','Backyard — Hammock'],{when:c=>c.week>=3},[
    ['A','We\'ve been in here a while. Do you realize how long it\'s been since we saw anybody? // I got a little emotional in the shower today and I don\'t know why.'],
    ['B','I know. It\'s the repetition that does it. // Same. It hits at random.'],
    ['A','I\'m proud of us for making it this far. // Some days I wonder what I\'d say to the person I was before I came in.'],
    ['B','Me too. Let\'s remember this. // I think I\'d say, hang in there. It\'s going to be a ride.'],
    ['A','Group hug? Just us two? // Okay, come here.']
  ]);
  S('prank','fun','close',['Kitchen','Bedroom','Living Room'],{when:c=>c.minute>=T(10)},[
    ['A','Okay, hear me out. I have the dumbest idea. // Shh, listen. I\'m going to do something terrible.'],
    ['B','I\'m already scared. // Oh no. Do I need to be a witness?'],
    ['A','We switch all the cups around so everybody\'s using the wrong ones. // We hide every single left shoe in the house.'],
    ['B','That\'s so childish. I love it. // That\'s evil. I\'m in. I\'ll take the bedroom.'],
    ['A','Don\'t laugh, they\'ll know. // Quick, someone\'s coming!'],
    ['B','I\'m dying. This is the best thing that\'s happened all week. // Act natural! Hi! Nothing\'s happening here!']
  ]);

  /* ===== romance, gossip, friction ===== */
  S('flirt-pool','flirt','flirt',['Backyard — Pool','Backyard — Hot Tub','Backyard — Hammock'],{flirtMax:1,fx:{flirt:1,warm:.6,depth:0},when:any},[
    ['A','You\'re staring. // I can feel you looking at me.'],
    ['B','I am not. I\'m looking at the sky. Behind you. Which happens to have you in it. // Maybe. Is that a problem?'],
    ['A','Smooth. Very smooth. // That\'s the worst line I\'ve ever heard and I\'m kind of into it.'],
    ['B','I\'ve been told I\'m charming. Mostly by me. // I try. You make it easy.'],
    ['A','Ha. Okay, be honest, do you think people are talking about us? // Do you think everybody in this house is watching us right now?'],
    ['B','Everybody\'s always talking. Let them. // Probably. I don\'t care, do you?'],
    ['A','Not really. I just don\'t want it to mess with anything. // A little. I like this, and I don\'t want to wreck it.'],
    ['B','It won\'t. We\'re good. I\'ll say it again: we\'re good. // Whatever happens, I\'m glad I met you in here.'],
    ['A','Okay, now you\'re making me blush. // Stop. You\'re going to make me cry on a pool chair.']
  ]);
  S('flirt-kitchen','flirt','flirt',['Kitchen','Living Room','Bedroom'],{flirtMax:1,fx:{flirt:1,warm:.6,depth:0},when:c=>c.minute>=T(10)},[
    ['A','Can I borrow your shirt? Mine\'s dirty. // Come sit with me, I\'m bored.'],
    ['B','You can borrow my shirt, but I want it back. And a thank you. // Bored with me or just bored?'],
    ['A','Just you. Obviously. // Definitely with you. You\'re the only fun person in this house.'],
    ['B','Wow, high praise. In a house full of idiots. // Stop, I\'m going to blush.'],
    ['A','What? It\'s true. // I\'m serious! You make this place livable.'],
    ['B','You\'re making it hard to not like you. // That\'s dangerous. Careful.'],
    ['A','Who says I\'m trying not to? // Good. Don\'t stop.']
  ]);
  S('crush-secret','flirt','flirt',['Bathroom','Bedroom','Storage Room'],{flirtMin:1,needDepth:1,fx:{flirt:1,warm:1.2,depth:2},when:c=>c.minute>=T(20)},[
    ['A','Okay, I need to ask you something and you can\'t make it weird. // Be honest with me. What are we doing?'],
    ['B','Uh-oh. That\'s a real scary opening. // I\'ve been wondering the same thing, actually.'],
    ['A','I like you. Like, more than I should in a game like this. // I just don\'t want to pretend this is nothing.'],
    ['B','I like you too. That\'s the problem. We\'re in a game where everybody\'s watching. // I know. Me neither.'],
    ['A','So we keep it quiet and we keep the game separate? // So what do we do?'],
    ['B','Yeah. We keep it low-key. And we don\'t put each other in a corner. // We keep going and we trust each other. That\'s it.'],
    ['A','Okay. I can do that. // That\'s all I wanted to hear.']
  ]);
  S('gossip-annoying','gossip','any',['Bathroom','Bedroom','Backyard — Patio','Kitchen'],{x:'disliked',when:any},[
    ['A','Can I vent about {X} for like thirty seconds? // I need to say something about {X}. You can\'t repeat it.'],
    ['B','Please do. I\'ve been dying to. // Oh, I\'ve noticed. Go ahead.'],
    ['A','It\'s the little stuff. The way {X} just takes over every conversation. // {X} just rolls through the house like nobody else has an opinion.'],
    ['B','That\'s so true. And you can never tell what {X} is actually thinking. // And the dishes. Don\'t even get me started.'],
    ['A','I don\'t hate {X}. I just can\'t spend all day with that energy. // I like {X} fine. In small doses. Like, very small.'],
    ['B','Ha. Small doses is generous. // Okay, I feel better knowing it\'s not just me.'],
    ['A','Don\'t tell anyone I said that. // Delete that from your brain. I mean it.'],
    ['B','Vault. // I never heard a word.']
  ]);
  S('gossip-shady','gossip','any',['Bedroom','Backyard — Patio','Bathroom'],{x:'disliked',when:any},[
    ['A','Does something feel off with {X} to you lately? // I\'m not saying {X} is shady, but I\'m also not not saying that.'],
    ['B','Off how? // Okay, I\'ll bite. What did you see?'],
    ['A','I walked in and the whole room got quiet. {X} switched topics. Classic. // {X} was whispering with somebody and then got weirdly friendly with me. That\'s not an accident.'],
    ['B','That does sound like {X}. // I noticed it too. I didn\'t want to say anything.'],
    ['A','I\'m not paranoid. I\'m just saying watch. // Maybe I\'m reading into it. It\'s so hard to tell in here.'],
    ['B','Let\'s just keep an eye on it. // If it keeps happening, we say something.'],
    ['A','Agreed. Eyes open. // Okay, good. Don\'t let on that we\'re talking.']
  ]);
  S('gossip-nice','gossip','close',['Kitchen','Backyard — Lounge chairs'],{x:'liked',when:any},[
    ['A','Can I just say how much I like {X}? // I\'m kind of obsessed with {X} lately.'],
    ['B','Aw, yes! {X} is one of the good ones in here. // Right? You never see {X} complaining.'],
    ['A','And {X} actually listens. That\'s rare. // Every time I\'m down, {X} just shows up.'],
    ['B','It\'s true. We should do something nice for {X}. // I feel like {X} doesn\'t hear that enough.'],
    ['A','Let\'s make something for dinner. // We should tell {X} that. Today.']
  ]);
  S('petty-argument','drama','tense',['Kitchen','Living Room','Backyard — Patio'],{fx:{tense:1.4},makes:{type:'argument',label:'what happened between them earlier'},when:c=>c.minute>=T(10)},[
    ['A','Can we talk? Because I\'m getting a weird vibe from you lately. // I need to clear the air with you.'],
    ['B','What vibe? I\'m the same as I\'ve always been. // Go ahead. I\'m listening, but I\'m not going to be attacked.'],
    ['A','You\'ve been short with me and I don\'t know why. // You blew me off yesterday and then acted like nothing happened.'],
    ['B','I haven\'t blown you off. I\'ve been dealing with my own stuff. // That\'s not what happened. You\'re twisting it.'],
    ['A','Okay. Then tell me what I did. // I\'m not twisting. I\'m asking for a straight answer.'],
    ['B','Nothing! It\'s just everybody in here is exhausting. // Fine. You always make everything about you.'],
    ['A','Wow. That came out of nowhere. // Let\'s not do this, I don\'t want to be enemies.'],
    ['B','I\'m not saying that. I\'m saying I need space. // Neither do I. I just need you to stop acting like I\'m the problem.'],
    ['A','Fine. Space. But we\'re not done talking about this. // Okay. I\'m going to go cool off.']
  ]);
  S('confront-trust','drama','tense',['Living Room','Backyard — Patio','Kitchen'],{fx:{tense:1.2},makes:{type:'rumor',label:'the rumor going around'},when:c=>c.week>=2},[
    ['A','I heard something and I want to hear it from you. // Somebody told me you said something about me.'],
    ['B','Heard what? From who? // I haven\'t said anything. Who told you?'],
    ['A','It doesn\'t matter who. Did you say it or not? // I\'m not telling. But it sounded exactly like you.'],
    ['B','I said something, but it got twisted. I wasn\'t trashing you. // This is ridiculous. You\'re believing somebody over me?'],
    ['A','Then what did you say? // Then give me a reason not to.'],
    ['B','That I wasn\'t sure where your head was at. That\'s it. // I said I\'d been surprised by a couple of things. That\'s not an attack.'],
    ['A','That\'s still something you say to my face, not behind my back. // Okay. I hear you, but you hurt me.'],
    ['B','Fair. I\'m sorry. I should\'ve come to you. // I\'m sorry. I didn\'t mean it like that.'],
    ['A','Next time, come to me first. I mean it. // Okay. We\'re good. But don\'t do it again.']
  ]);
  S('big-blowup','drama','crowd',['Living Room','Kitchen'],{size:[5,10],autoChorus:true,groupTense:true,fx:{tense:1.4},when:c=>c.count>=5},[
    ['A','Everybody in this house is whispering and I\'m sick of it! // Can somebody tell me why every conversation stops when I walk in?'],
    ['B','Nobody\'s whispering about you. You\'re being dramatic. // Calm down, no one\'s doing anything.'],
    ['C','I don\'t know why we\'re doing this right now. // You can\'t just yell at everybody.'],
    ['A','I\'m not yelling! I\'m asking a simple question! // Then why does everybody look guilty?'],
    ['B','Because you\'re yelling! // Maybe if you weren\'t so intense, people would talk to you.'],
    ['C','Okay, okay. Both of you stop. // This is exactly what production wants. Let\'s all breathe.'],
    ['A','Fine. I\'m done. // I\'m just tired of being left out.'],
    ['B','Nobody\'s leaving you out. Come sit down. // We\'ll talk later, when everybody\'s calmer.']
  ]);
  S('apology','emotional','frenemy',['Backyard — Patio','Bedroom','Kitchen'],{fx:{heal:1.8,warm:1},when:any},[
    ['A','Do you have a second? I owe you an apology. // I\'ve been feeling bad about yesterday.'],
    ['B','You don\'t have to. // Okay. I\'m listening.'],
    ['A','I do. I was out of line and I took everything out on you. // I snapped and it wasn\'t fair. This place is getting to me.'],
    ['B','Thank you. I was kind of hurt, honestly. // I appreciate that. I wasn\'t exactly perfect either.'],
    ['A','I know. I\'m sorry. I like having you in my corner. // I never want to be the person who makes this place worse.'],
    ['B','You\'re not. We\'re good. Come here. // We\'re good. Let\'s just let it go.']
  ]);
  S('jealous','drama','frenemy',['Bedroom','Living Room','Kitchen'],{x:'liked',fx:{tense:.7},when:any},[
    ['A','I\'m just going to say it. It seems like you\'re spending a lot of time with {X} lately. // I noticed you and {X} have been inseparable.'],
    ['B','Are you jealous? Seriously? // So? We\'re hanging out. That\'s allowed.'],
    ['A','No! Maybe a little. I just feel like I\'m not in the loop anymore. // I\'m not jealous. I\'m just saying it feels different.'],
    ['B','You\'re in the loop. I talk to you all the time. // I can\'t be in one place all day.'],
    ['A','I know. It\'s dumb. I\'m just insecure in here. // Okay, I\'ll drop it. I just needed to say something.'],
    ['B','I\'m glad you said something. Come on. We\'re good. // Thank you for being honest. I\'ll be better.']
  ]);
  S('rant-hot','drama','any',['Bathroom','Bedroom','Backyard — Patio'],{x:'disliked',when:c=>c.week>=2},[
    ['A','I swear if {X} says one more thing today, I\'m going to lose it. // I cannot be around {X} for another second.'],
    ['B','What happened? Take a breath. // Uh-oh. What did {X} do now?'],
    ['A','Same thing as always. Acting like everybody\'s on {X}\'s side. // It\'s not even one thing. It\'s everything.'],
    ['B','Okay, but you can\'t blow up. That\'s what {X} wants. // I get it. I don\'t love it either.'],
    ['A','I know. I\'m just so sick of biting my tongue. // You\'re right. I\'ll cool off.'],
    ['B','Go for a walk. I\'ll be here. // Come on, let\'s go outside for a bit.']
  ]);

  /* ===== game talk: only what the house could know at that time ===== */
  const wasSaved=(c,P)=>c.vetoUsed&&c.saved&&c.saved.id===P.B.id;
  S('pre-noms-worry','strategy','any',['Bedroom','Kitchen','Backyard — Patio','Bathroom'],{when:c=>!c.hasNoms&&c.hoh,hohNotInScene:true},[
    ['A','Be honest. Do you think I\'m safe this week? // Okay, what\'s your gut say about {hoh}? Who\'s going up?'],
    ['B','I don\'t know, {hoh} hasn\'t said anything to me. // I\'d like to think we\'re fine, but {hoh} has been super hard to read.'],
    ['A','That\'s what scares me. {hoh} has been so nice that it feels like a setup. // Everybody keeps telling me I\'m good, which is exactly what you\'d say right before nominating someone.'],
    ['B','Don\'t spiral. If you\'re nervous, go talk to {hoh}. // Honestly, we\'ll know soon. Don\'t drive yourself crazy.'],
    ['A','I can\'t help it. I want to just go up there and ask. // Easy for you to say, you\'re not worried.'],
    ['B','I\'m worried too. Everybody\'s worried. That\'s HOH week. // Welcome to HOH week. Everybody\'s a nervous wreck until the ceremony.'],
    ['A','If you hear anything, tell me first. // Promise you\'ll tell me if you hear anything?'],
    ['B','Of course. Same for you.']
  ]);
  S('hoh-room-plan','strategy','hoh',['HOH Room'],{when:c=>!c.hasNoms&&c.hoh&&c.hohNoms.length>=2},[
    ['A','Okay, come in, shut the door. I want to run something by you. // Thank you for coming up. I need a second pair of ears.'],
    ['B','Sure. This room is unreal, by the way. // I\'m here. What\'s going on?'],
    ['A','I have to put two people on the block, and I\'ve been going back and forth all day. // Honestly, I hate this part. Nobody warns you it\'s the worst part of winning.'],
    ['B','That\'s the job. Who are you thinking? // Take your time. What are your options?'],
    ['A','I keep landing on {hn1} and {hn2}. Not a final decision, but that\'s where my head is. // {hn1} and {hn2}, probably. I haven\'t told anybody that.'],
    ['B','I get why. That makes sense for your game. // Okay. That\'s a big move. How do you think they\'ll take it?'],
    ['A','Not well. But if I\'m going to be in this room, I\'m not going to waste it. // I don\'t love it, but I think it\'s the right play.'],
    ['B','I\'ll back you either way. Just keep me in the loop. // You know I\'m with you. Just don\'t blindside me.'],
    ['A','I won\'t. This stays in this room. // Thank you. This stays between us.']
  ]);
  S('hoh-room-plan-b','strategy','hoh',['HOH Room'],{when:c=>!c.hasNoms&&c.hoh&&c.hohNoms.length>=2},[
    ['A','I need to talk it through with somebody and you\'re the only one I trust right now. // Can you tell me if I\'m crazy?'],
    ['B','You\'re not crazy. What\'s the plan? // I\'m here. Go.'],
    ['A','I\'m looking at {hn1} and {hn2}. I\'m not sure about it. // My list is short. {hn1} and {hn2}.'],
    ['B','Why those two? // Okay. Walk me through it.'],
    ['A','Because it\'s the least damaging thing I can do while still making a move. // Because if I don\'t, I\'m going to be next, and I know it.'],
    ['B','That makes sense. I wouldn\'t change it. // Okay. I\'d just be ready for the fallout.'],
    ['A','I\'ll be ready. Thanks for listening. // Thanks. I needed to hear it out loud.']
  ]);
  S('hoh-cam-pre','cam','solo',['HOH Room','Bedroom'],{when:c=>!c.hasNoms&&c.hoh&&c.hohNoms.length>=2,hohIsA:true},[
    ['A','It\'s the most surreal thing, sleeping in this bed and knowing everyone\'s watching to see what I do. // Every person in this house wants me to say their name is safe. I can\'t say that to everyone.'],
    ['A','My list keeps changing. Right now I\'m thinking {hn1} and {hn2}, but I\'m not locking it in. // If I follow my gut it\'s {hn1} and {hn2}. I\'m going to sleep on it and see who comes to talk to me.'],
    ['A','The hardest part is I like most of these people. But this is Big Brother, I didn\'t come here to make friends. Okay, I came here to make a couple friends. // I just don\'t want to make a decision I regret.']
  ]);
  S('hoh-explains','strategy','hohnom',['HOH Room','Bedroom','Backyard — Patio'],{when:c=>c.hasNoms&&c.hoh&&!c.vetoDone},(c,P,t)=>{
    const cold=t==='tense';
    return [
      ['A',cold?'You\'re going to hear this from somebody else, so I\'m telling you myself: you\'re on the block. // I figured I\'d tell you before you start asking around.':'I wanted to talk to you before anybody else did. You\'re on the block, and I wanted to look you in the eye. // Hey, can we talk for a minute? I owe you an explanation.'],
      ['B',cold?'Wow. Okay. And I\'m supposed to say what, exactly? // I\'m not surprised. You never liked me.':'I\'m not going to lie, that hurt. I thought we were good. // I\'m... honestly shocked. I thought we were in a good place.'],
      ['A',cold?'It\'s not personal. It\'s the game. // I made a decision for my game. I\'m not going to apologize for it.':'It\'s not personal at all. I need you to know that. // It\'s the game, nothing else. I swear it.'],
      ['B',cold?'Everything\'s personal in here. // Don\'t insult me. Just don\'t.':'Then why me? What did I do? // I want to believe that, but you have to understand how this looks.'],
      ['A',cold?'You\'re not a pawn to me, you\'re a threat. That\'s the honest answer. // I think you\'re playing a different game than me, and I can\'t ignore that.':'I think you can win the veto and stay safe. Honestly, you\'re not my target. // You\'re a pawn, and that\'s the truth. I need the veto to stay on the other person.'],
      ['B',cold?'Fine. Then I\'ll fight for it. // That\'s the first honest thing you\'ve said all week.':'I\'ll fight. I\'ll play for the veto. // I want to trust you. I do. Don\'t make me regret it.'],
      ['A',cold?'You do that. // That\'s fair.':'That\'s all I ask. // And I mean it, if you win it, we\'ll talk.'],
      ['B',cold?'Is that all? // I\'m going to go lie down.':'Thanks for telling me yourself. That says something. // Okay. I\'ll go take a minute.']
    ];
  });
  S('hoh-explains-b','strategy','hohnom',['HOH Room','Backyard — Patio','Bedroom'],{when:c=>c.hasNoms&&c.hoh&&!c.vetoDone},(c,P,t)=>[
    ['A',t==='tense'?'Okay. Let\'s just do this. You know why you\'re up. // I\'ll save us both the time. You\'re on the block.':'This is the worst part of my week. I put you up. I\'m so sorry. // I didn\'t sleep because of this. You\'re on the block.'],
    ['B',t==='tense'?'I knew it. I could see it coming a mile away. // Of course. Of course I am.':'I\'m... wow. I don\'t even know what to say. // I appreciate you telling me, but I\'m kind of stunned.'],
    ['A',t==='tense'?'This isn\'t a fight. It\'s a decision. // I\'m not interested in a screaming match.':'If it helps, I\'m not looking at you as a target. You\'re the best person for what I need this week. // I\'m not coming after you. I promise.'],
    ['B',t==='tense'?'Then you\'re going to have to say it to my face every day. // I\'m not going to be quiet about it.':'Then why do it? Why not somebody else? // It doesn\'t feel that way from where I\'m sitting.'],
    ['A','Because I couldn\'t come up with a better plan. And I need the house to see it. // Because somebody has to be up. Nothing more.'],
    ['B','Okay. Then let me win the veto. // I\'ll deal with it. But I\'m not going to be a doormat.']
  ]);
  S('hoh-explains-c','strategy','hohnom',['HOH Room','Bedroom'],{when:c=>c.hasNoms&&c.hoh&&!c.vetoDone},[
    ['A','Short version: I put you up. Long version: I\'m sorry. // I\'ll be fast. You\'re on the block this week.'],
    ['B','I figured when everyone went quiet. // Wow. Okay. Wow.'],
    ['A','If you win the veto, I\'m not going to be mad. That\'s the honest truth. // Nobody\'s trying to send you home. I just need to get through the week.'],
    ['B','That\'s a weird thing to say to someone you just nominated. // I don\'t believe that, but thank you for saying it.'],
    ['A','I know. It\'s a weird game. // I know it sounds backwards.'],
    ['B','I\'m going to go lie down and be upset. Then I\'m going to fix it. // Give me a little time. I\'ll come find you later.']
  ]);
  S('nominee-reacts','emotional','nomfriend',['Bedroom','Bathroom','Backyard — Hammock'],{when:c=>c.hasNoms&&!c.vetoDone,hohNotInScene:true},[
    ['A','I\'m on the block. I can\'t believe I\'m on the block. // I\'m going up. I\'m sitting up there next to {other}. This is the worst.'],
    ['B','Hey, hey, look at me. It\'s not over. // I\'m so sorry. I didn\'t see that coming either.'],
    ['A','{hoh} looked me in the face and said it\'s nothing personal. What does that even mean? // I thought we were good. Is everybody lying to me?'],
    ['B','It means {hoh} needed a name on the board. You\'re not going home yet. // I don\'t know. But I\'m not lying to you.'],
    ['A','What do I do? Do I campaign? Do I sit quiet? // I\'m not good at campaigning. I\'m just going to sound desperate.'],
    ['B','You win the veto. That\'s Plan A. If you don\'t, we count votes. // Don\'t campaign yet. Win the veto and we\'ll deal with the rest after.'],
    ['A','Okay. Okay. Veto. I can do that. // Thank you for being here. I mean it.'],
    ['B','Always. Take a breath. We\'ll figure it out.']
  ]);
  S('nominee-reacts-b','emotional','nomfriend',['Bathroom','Bedroom','Backyard — Lounge chairs'],{when:c=>c.hasNoms&&!c.vetoDone,hohNotInScene:true},[
    ['A','Okay. Okay. I\'m fine. I\'m totally fine. I\'m not fine. // I\'m on the block. I can\'t feel my face.'],
    ['B','Breathe. Sit. Do you want water? // Come here. Look at me. You\'re okay.'],
    ['A','I did everything right. I was nice to everyone. I stayed out of it. // I thought I was in a good spot. I guess I was wrong.'],
    ['B','Sometimes it\'s not about what you did. It\'s about what they need this week. // It\'s a game decision. It\'s not a vote of confidence in anything.'],
    ['A','Can I win the veto? Is that even possible? // What if I lose and go home?'],
    ['B','You can. People win it all the time. And if you don\'t, we\'ll campaign hard. // Then we\'ll get the votes. We\'re not there yet.'],
    ['A','Okay. Thank you. Just stay with me for a bit. // Okay. I\'m going to take it one day at a time.'],
    ['B','Not going anywhere.']
  ]);
  S('nominee-reacts-c','drama','nomfriend',['Bedroom','Bathroom','Backyard — Patio'],{when:c=>c.hasNoms&&!c.vetoDone,hohNotInScene:true},[
    ['A','I can\'t believe {hoh} did that. After everything I did for this game! // I\'m so mad I could scream.'],
    ['B','Be careful. People can hear you. // I know. Keep your voice down and tell me.'],
    ['A','I\'ve been loyal. I\'ve been honest. And this is how I get treated? // It\'s so disrespectful.'],
    ['B','I\'m not defending {hoh}. But don\'t say that where people can hear. // I hear you. Use that anger. Don\'t waste it.'],
    ['A','I know. I\'m going to use it. I\'m going to win the veto. // Okay. Okay. You\'re right.'],
    ['B','That\'s the plan. And I\'ll do whatever I can to help. // Good. Take a walk. Come find me in ten.']
  ]);
  S('nominee-blowup','drama','hohnom',['HOH Room','Living Room','Backyard — Patio'],{fx:{tense:1.2},when:c=>c.hasNoms&&c.hoh&&!c.vetoDone,needTense:true},[
    ['A','You and I need to talk. Now. // Got a minute? Because I have a lot to say.'],
    ['B','I\'m listening, but I\'m not going to be yelled at. // I figured you\'d come find me.'],
    ['A','You put me on the block after everything I\'ve done for you in this game! // I\'m not going to pretend I\'m okay with this.'],
    ['B','It\'s the game. It\'s not something I did to hurt you. // I made a choice. I\'d do it again.'],
    ['A','That\'s a cop out. // Then say it to my face. I\'m not a pawn, I\'m a person.'],
    ['B','Fine. You\'re a threat. I don\'t trust where your head is at. // You\'ve been playing both sides. Everybody sees it.'],
    ['A','That\'s a lie and you know it. // Wow. So that\'s what you really think.'],
    ['B','I\'m done with this conversation. // We can talk when you\'ve calmed down.']
  ]);
  S('noms-speculate','strategy','any',['Living Room','Bedroom','Kitchen','Bathroom'],{when:c=>!c.hasNoms&&c.day==='Friday'&&c.minute>=T(10),hohNotInScene:true},[
    ['A','The ceremony is today. I feel like I\'m going to be sick. // Ceremony day. I didn\'t sleep at all.'],
    ['B','Same. Everyone keeps saying they\'re safe and I don\'t believe it. // Let\'s not talk about it. I\'ll just freak out.'],
    ['A','Who do you think {hoh} puts up? // I\'ve got three guesses. And I don\'t like any of them.'],
    ['B','I honestly don\'t know. {hoh} has been so quiet. // Could be a few people. I just hope it\'s not me.'],
    ['A','If it\'s me, I\'m going to cry. If it\'s you, I\'m going to cry for you. // I\'m going to go shower. Maybe it\'ll calm me down.'],
    ['B','Good luck. Whatever happens, we\'re good, okay? // Let\'s meet up right after.']
  ]);
  S('noms-speculate-b','strategy','any',['Kitchen','Bedroom','Backyard — Patio'],{when:c=>!c.hasNoms&&c.day==='Friday'&&c.minute>=T(10),hohNotInScene:true},[
    ['A','Is it just me, or is everybody acting weirdly nice? // Everybody\'s being so sweet to {hoh} today. It\'s making me nervous.'],
    ['B','It\'s not just you. It\'s a performance. // Ha. Yeah. People are practically carrying {hoh}\'s bags.'],
    ['A','I\'m trying to figure out who\'s safe and who isn\'t. Nobody will say. // I don\'t know whether to campaign or play it cool.'],
    ['B','Play it cool. You don\'t want to look desperate. // I\'d say wait. Whatever you say now won\'t change anything.'],
    ['A','You\'re right. I\'ll just go eat something. // Okay. I\'ll just eat and pretend I\'m calm.'],
    ['B','Eat. Hydrate. Watch the show. // We\'ll know in a couple of hours.']
  ]);
  S('veto-pre','strategy','any',['Living Room','Backyard — Patio','Kitchen'],{when:c=>c.povPlayersKnown&&!c.povDone,needPlayers:true,notPlayers:true},[
    ['A','So the veto players are {pp}. How are you feeling about that? // Did you hear who\'s playing? {pp}. Honestly, it could be anybody\'s game.'],
    ['B','Nervous. I just hope it\'s not something super physical. // I think whoever wins it holds the week in their hands.'],
    ['A','If you win, what do you do with it? // What are you hoping for? I mean really.'],
    ['B','Honestly? I take the shot and see what happens. // I\'d probably keep the nominations the same and not stir anything up.'],
    ['A','That\'s what I\'d do too. Ha. // If it was me, I\'d be sweating right now.'],
    ['B','If you win, you better remember me. // Everyone\'s a liar in veto week.'],
    ['A','I\'ll remember. Cross my heart. // Ha. We\'ll see who wins and who cries.']
  ]);
  S('veto-day-morning','social','crowd',['Kitchen','Living Room'],{size:[4,8],autoChorus:true,when:c=>c.day==='Saturday'&&c.minute<T(15)&&c.count>=4},[
    ['A','Is it today? Is the veto today? My stomach hurts. // Did anybody sleep? I\'m wrecked.'],
    ['B','Pretty sure it\'s today. They always do it when you least expect. // I barely slept. I kept running through every possible comp.'],
    ['C','Just don\'t think about it. Eat something. // Whoever\'s playing, please eat. You can\'t compete on a coffee and a granola bar.'],
    ['A','I\'m going to throw up. // I\'m fine. I\'m so fine. I\'m totally fine.'],
    ['B','You\'re not fine. It\'s okay. // We\'re all freaking out. It\'s a thing.'],
    ['C','Good luck to everybody. Seriously. May the best person win. // And may it not be anybody who\'s going to ruin my week.']
  ]);
  S('veto-day-morning-b','social','crowd',['Kitchen','Backyard — Patio'],{size:[4,8],autoChorus:true,when:c=>c.day==='Saturday'&&c.minute<T(15)&&c.count>=4},[
    ['A','Does anybody know what time it is? Today feels like it\'s going to be a big one. // I woke up feeling like something\'s about to happen.'],
    ['B','It\'s veto day. Everything feels like that on veto day. // That\'s just nerves. It\'s always like that.'],
    ['C','I\'m just going to eat as much as I can. You can\'t play a comp on an empty stomach. // I don\'t care about anything until I\'ve had a coffee.'],
    ['A','Do you think they\'ll make us do something gross? // Please let it be a puzzle. I\'m good at puzzles.'],
    ['B','It\'s going to be something slippery. It\'s always something slippery. // Last time I got a face full of slime. Never again.'],
    ['C','Good luck to everyone playing. Don\'t forget the rest of us who just want to watch from the couch. // Somebody grab the popcorn.']
  ]);
  S('veto-day-ready','fun','group',['Living Room','Bedroom'],{when:c=>c.day==='Saturday'&&c.minute>=T(15,40)&&c.minute<T(19,20)&&c.povPlayersKnown,pp:true},[
    ['A','Do I look okay? Is this the right outfit for a mystery competition? // Should I wear sneakers? I don\'t know what they\'re going to make us do.'],
    ['B','You look fine. You\'re overthinking it. // Wear whatever you can move in.'],
    ['C','I always get stuck in the first round. // I hope it\'s not a memory thing. I can\'t remember what I had for breakfast.'],
    ['A','Group hug before we go in? // Okay, everybody, no hard feelings. Whoever wins, wins.'],
    ['B','Please. Let\'s just get it over with. // Okay, let\'s go before I lose my nerve.']
  ]);
  S('nominee-asks-pov','strategy','povnom',['Backyard — Patio','Bedroom','Kitchen'],{when:c=>c.povDone&&!c.vetoDone&&c.pov},(c,P,t)=>[
    ['B','Congrats on the win. Seriously. I\'m happy it was you. // Hey, you got a second? I know it\'s a lot right now.'],
    ['A','Thanks. I\'m still in shock. // Thank you. I\'m exhausted. Go ahead.'],
    ['B','I\'m not going to beg. I just want to know where my head should be at. // I\'m on the block, so you know what I\'m going to ask.'],
    ['A',wasSaved(c,P)?'I hear you. I really do. I\'m not ready to say anything out loud, but you\'re definitely on my mind. // Don\'t panic. I\'m thinking about it, and you\'re one of the people I\'m thinking about.':t==='tense'?'I\'m not making any promises to anybody. // I\'ll let you know when I know.':'I wish I could give you an answer right now. I\'m going to sleep on it. // I\'m not ready to say anything, but I\'m not ignoring you either.'],
    ['B',wasSaved(c,P)?'That\'s all I need. Thank you. // Okay. I trust you.':'I get it. I just needed to say it out loud. // Okay. I\'ll try not to freak out.'],
    ['A','Don\'t read into this. I\'m just trying to make the best choice for me. // Please just give me some time.'],
    ['B','Take it. I\'ll be here. // I will. Thanks for listening.']
  ]);
  S('nominee-asks-pov-b','strategy','povnom',['Backyard — Pool','Backyard — Lounge chairs','Kitchen'],{when:c=>c.povDone&&!c.vetoDone&&c.pov},(c,P,t)=>[
    ['B','I swore I wasn\'t going to bring this up. And here I am, bringing it up. // Okay, I\'m going to be the most annoying person in the house for a minute.'],
    ['A','I know what\'s coming. Say it fast, like a bandage. // Ha. Go ahead. I\'ve been expecting this since the comp.'],
    ['B','You\'ve got the power. I\'m on the block. I\'d like to not be on the block. // What would it take for me to come off?'],
    ['A',wasSaved(c,P)?'I\'m not saying no. That\'s all you get right now. // Let\'s just say I\'m not blind to your situation.':t==='tense'?'I appreciate you coming to me. I\'m not promising a thing. // You\'re asking the wrong person for a guarantee.':'It\'s not that simple. I have my own week to think about. // I\'ve got a lot of people asking. I\'m trying to be fair to everyone.'],
    ['B','I get it. I\'m not asking for a promise. I\'m asking you to think about it. // That\'s fair. I just didn\'t want to say nothing and regret it.'],
    ['A','I\'ll think about it. Really. // I\'ll keep it in mind. That\'s a real answer, I promise.'],
    ['B','That\'s all I can ask. Thank you. // Thanks. I won\'t bug you again. At least until dinner.']
  ]);
  S('nominee-asks-pov-c','strategy','povnom',['Bedroom','Bathroom','Backyard — Hammock'],{when:c=>c.povDone&&!c.vetoDone&&c.pov},(c,P,t)=>[
    ['B','Can I be honest with you, no strategy, no game? // I don\'t want to talk game. I just need to say something.'],
    ['A','Sure. I\'m listening. // Okay. Go ahead.'],
    ['B','I\'m scared. I\'ve never been on the block before and I don\'t know how to act. // This week has been the hardest of my life, and it\'s only been a few days.'],
    ['A',t==='tense'?'I hear you. I\'m not going to pretend we\'re close, but I hear you. // That\'s a lot. Thanks for telling me.':'I know. I\'d be a mess too. // Hey, it\'s okay. It happens to everyone.'],
    ['B','I don\'t expect you to fix it. I just want you to know it matters to me. // I just want you to see me as a person, not just a name on the board.'],
    ['A',wasSaved(c,P)?'I do. And I\'m going to think hard about it. // You\'re more than a name to me. I\'m thinking hard about what to do.':'I do. I really do. I just have a lot to weigh. // I see you. I\'m not going to forget this conversation.'],
    ['B','Thank you. That helps more than you know. // Okay. I feel better. Thanks.']
  ]);
  S('pov-hoh-negotiate','strategy','povhoh',['HOH Room','Bedroom','Backyard — Patio'],{when:c=>c.povDone&&!c.vetoDone&&c.pov&&c.hoh&&c.pov.id!==c.hoh.id},[
    ['A','So. The veto. I know you\'re wondering what I\'m going to do. // Okay. I\'ll just say it: I have the veto, and you\'re the HOH.'],
    ['B','I am. And I\'m trying not to look like I\'m dying to ask. // Yeah. I\'m not going to pretend I\'m not nervous.'],
    ['A','I don\'t want to blow up your game. But I\'m not going to ignore my own. // I want to make a move that works for both of us.'],
    ['B','Then let\'s figure it out together. What do you need from me? // What would make you comfortable?'],
    ['A','Just honesty. No surprises on ceremony day. // I need to know I\'m not going to be a target after this.'],
    ['B','You won\'t. You have my word. // Done. I won\'t forget it.'],
    ['A','Okay. We\'ll talk again before the ceremony. // Good. Nobody needs to know about this chat.'],
    ['B','Agreed.']
  ]);
  S('pov-hoh-negotiate-b','strategy','povhoh',['HOH Room','Backyard — Lounge chairs','Bedroom'],{when:c=>c.povDone&&!c.vetoDone&&c.pov&&c.hoh&&c.pov.id!==c.hoh.id},[
    ['A','I know you\'ve been waiting for me to say something. // So I\'m going to be as straight as I can be.'],
    ['B','I\'m all ears. No pressure, obviously. // Okay. Say it. I can take it.'],
    ['A','I\'m not going to do anything I can\'t explain to myself later. // I\'m thinking about what\'s best for my game and also not blowing up yours.'],
    ['B','I respect that. Just don\'t make me look like an idiot. // I\'m trying not to be paranoid. But I\'m paranoid.'],
    ['A','I won\'t. I\'ll tell you before it happens. // You\'ll hear it from me. Not from the room.'],
    ['B','That\'s all I want. // Deal.']
  ]);
  const povUse=(c,use,keep)=>c.willUse?(c.povOnBlock?use[1]:use[0]):keep;
  S('pov-cam','cam','solo',['Bedroom','Backyard — Lounge chairs'],{when:c=>c.povDone&&!c.vetoDone&&c.pov,povIsA:true},(c)=>[
    ['A','I won the veto! I can\'t believe it! I\'m shaking! // That feels amazing. This is the best feeling in the house.'],
    ['A',povUse(c,['I\'m leaning toward using it. I\'ll sleep on it, but I think I know what I have to do. // Everybody\'s going to ask me for a deal. I\'m probably going to use it, but I\'m not telling anyone yet.','I\'m using it on myself. That\'s not even a question. // I\'m coming off the block. I\'m just not telling anyone yet.'],'I\'m not planning on using it. I\'m not sure anyone believes me, but that\'s where I am right now. // My gut says leave it alone. People are going to be mad, but I\'ve got to play my game.')],
    ['A',c.povOnBlock?'I came into this weekend on the block and now I get to decide how it ends. // Everybody who was avoiding me yesterday is suddenly my best friend.':'Everybody\'s going to be nice to me for the next two days. I\'m going to enjoy it. // I\'ll just keep everyone guessing until the ceremony.']
  ]);
  S('pov-cam-b','cam','solo',['Backyard — Hammock','Bathroom','Bedroom'],{when:c=>c.povDone&&!c.vetoDone&&c.pov,povIsA:true},(c)=>[
    ['A','I won the Power of Veto and I\'m smiling so hard my face hurts. // That was nuts. I wasn\'t sure I had it until the end.'],
    ['A',povUse(c,['I know what people want. I also know what\'s best for me. I think those line up, so we\'ll see. // I\'m leaning toward using it. I want to see how everyone acts over the next day first.','Being on the block, using it on myself is the obvious play. I\'m just going to let everyone sweat. // I\'m using it to save myself. The only question is who goes up instead.'],'The smart thing, for me, is probably to leave things alone. Everybody will be mad, and I\'ll just have to deal with it. // I\'m not looking to use it unless something changes.')],
    ['A','People are already treating me differently. Offering me snacks. It\'s hilarious. // I just have to make sure I don\'t make a promise I can\'t keep.']
  ]);
  S('pov-cam-c','cam','solo',['Bedroom','Bathroom'],{when:c=>c.povDone&&!c.vetoDone&&c.pov,povIsA:true},(c)=>[
    ['A','Veto winner. Veto winner! I didn\'t think I\'d ever say it. // I won. I actually won something.'],
    ['A',povUse(c,['There are a couple of ways to play this, and I\'m leaning toward using it. Not telling anybody yet. // I\'m going to use the veto, I think. But I\'m keeping it to myself until the ceremony.','I\'m going to use it on myself. I\'m keeping it quiet until the ceremony. // I\'m taking myself down. I just have to get through the next day without smiling.'],'I don\'t think I\'m going to use it. That\'s going to upset people, but I have to protect myself. // My plan is not to use it. I\'m going to let everybody sweat.')],
    ['A',c.povOnBlock?'Last night I thought I might be going home. Tonight I\'m sleeping like a baby. // I\'m not nervous anymore, which is such a good feeling.':'The nice part is I don\'t have to be nervous this week. The scary part is everybody wants something. // I\'m going to sleep so well tonight.']
  ]);
  S('post-ceremony','strategy','any',['Bedroom','Backyard — Patio','Living Room'],{when:c=>c.vetoDone&&c.day==='Monday',povNotInScene:true,replNotInScene:true},(c)=>[
    ['A',c.vetoUsed?'I did not see that coming. {pov} actually used it. // So {pov} used the veto. I need a second to process.':'And {pov} didn\'t use it. So nothing changes. // Wow. {pov} just kept it. I thought something would happen.'],
    ['B',c.vetoUsed?'I know. The whole room went silent. // It\'s going to change everything for the vote.':'Honestly, I was ready for a shakeup. // I guess it\'s still the same two sitting there.'],
    ['A',c.repl?'And now {repl} is on the block. That\'s going to be a mess. // So {repl} goes up. How does that change the numbers?':'So now we count votes. // Now it\'s about votes.'],
    ['B','I think we have a few days of chaos before Thursday. // We need to know where everybody stands.'],
    ['A','Let\'s not freak out. We\'ll talk to people one at a time. // Okay. We\'ll split up and see who\'s who.'],
    ['B','Sounds good. Keep it quiet.']
  ]);
  S('post-ceremony-b','strategy','any',['Bedroom','Backyard — Patio','Kitchen'],{when:c=>c.vetoDone&&c.day==='Monday',povNotInScene:true,replNotInScene:true,hohNotInScene:true},(c)=>[
    ['A',c.vetoUsed?'Okay, that was a shock. I thought {pov} was going to stay out of it. // So that happened. {pov} used the veto.':'I\'m relieved and annoyed at the same time. {pov} kept everything the same. // So {pov} didn\'t use it. Everybody exhale.'],
    ['B',c.vetoUsed?'Did you see {hoh}\'s face? Pure panic. // I think the HOH is going to lose sleep tonight.':'It\'s weirdly anticlimactic. I was expecting drama. // I\'m glad. A quiet week is a good week.'],
    ['A',c.repl?'And now {repl} has to deal with being on the block. That\'s going to be rough. // Poor {repl}. That\'s going to shake things up.':'So it\'s still the same two. We know where the votes are, I guess. // We know what we\'re dealing with now.'],
    ['B','Let\'s see who\'s going to talk to who. // Now the real work starts.'],
    ['A','Don\'t get comfortable. Everything can change. // Keep your eyes open.']
  ]);
  S('repl-reacts','emotional','nomfriend',['Bedroom','Bathroom','Backyard — Hammock'],{when:c=>c.vetoDone&&c.repl,replIsA:true,hohNotInScene:true,povNotInScene:true},[
    ['A','I\'m the replacement. Do you know how that feels? Like I\'m the leftover. // I was just sitting there and then, bam, I\'m up. I didn\'t even do anything.'],
    ['B','Don\'t say that. It\'s a good chance to show people how much they want you. // I\'m sorry. I know it\'s the worst feeling.'],
    ['A','I\'m not mad at {pov}. It\'s the game. I\'m just... I don\'t know. // I\'m mad at {hoh}. But I\'ll smile. It\'s not the end.'],
    ['B','You\'ve got this. Start talking to people. // We\'ll make a plan. One person at a time.'],
    ['A','Okay. Okay. Thanks. // I just need a hug.']
  ]);
  S('repl-reacts-b','emotional','nomfriend',['Bedroom','Bathroom'],{when:c=>c.vetoDone&&c.repl,replIsA:true,hohNotInScene:true,povNotInScene:true},[
    ['A','I didn\'t even have time to react. They said my name and I just sat there. // That was the longest walk of my life.'],
    ['B','You did great. You didn\'t cry. // You held it together. That\'s not nothing.'],
    ['A','I\'m not mad. I\'m confused. Why me? // I just want to know what I did.'],
    ['B','It\'s probably not about you. It\'s about the board. // You\'re a name that makes the numbers work for them. Nothing else.'],
    ['A','That doesn\'t make me feel better. // That\'s somehow worse.'],
    ['B','I know. But it means you can change it. // But it means people can be talked to.']
  ]);
  S('campaign-early','strategy','nomvoter',['Backyard — Patio','Bedroom','Kitchen'],{when:c=>c.hasNoms&&!c.vetoDone&&['Saturday','Sunday','Monday'].includes(c.day)},(c,P,t)=>[
    ['A','I don\'t want to make this awkward. I just want to know where your head is at. // Can I ask you something? Completely honest.'],
    ['B',t==='close'?'You know I love you. Ask me anything. // Of course. You can always ask me.':'Sure. You can ask. // That depends on the question.'],
    ['A','If it came down to a vote, would you keep me? // I\'m not asking for a promise. I just want an honest read.'],
    ['B',t==='close'?'I want to. I really do. It\'s too early for anything solid, though. // I\'d lean toward you, honestly. But it\'s early.':t==='tense'?'I\'m not going to lie to you. I haven\'t decided anything. // I\'ll think about it.':'I\'m still figuring out my own game. I can\'t promise anything. // It\'s a lot to ask this early.'],
    ['A','That\'s fair. I appreciate it. // I\'m not asking for much. Just don\'t make up your mind before you talk to me.'],
    ['B','I won\'t. I\'ll let you know. // That\'s fair. Deal.']
  ]);
  S('campaign-early-b','strategy','nomvoter',['Kitchen','Backyard — Patio','Bedroom'],{when:c=>c.hasNoms&&!c.vetoDone&&['Saturday','Sunday','Monday'].includes(c.day)},(c,P,t)=>[
    ['A','I know it\'s early. But I\'ve been thinking, and I wanted to ask you something. // I wanted to get ahead of this before everyone starts begging.'],
    ['B','Go ahead. // Okay. Shoot.'],
    ['A','What would it take for you to want to keep me? // If it comes to a vote, what\'s going to matter most to you?'],
    ['B',t==='close'?'Honestly? Just keep being you. That\'s enough for me. // You already have it. I just don\'t know what the numbers are.':'I\'d want to see who has the most to lose, to be honest. I\'m not set yet. // It depends on a lot of things, honestly. I\'ll know more later.'],
    ['A','Fair enough. // That\'s honest. Thank you.'],
    ['B','Don\'t panic. It\'s a long week. // Let\'s talk again after the veto.']
  ]);
  const VOTE_DAYS=['Tuesday','Wednesday','Thursday-pre-eviction'];
  S('campaign-vote','strategy','nomvoter',['Backyard — Patio','Bedroom','Kitchen','Living Room'],{when:c=>c.vetoDone&&c.hasNoms&&c.hasEviction&&VOTE_DAYS.includes(c.day),voteTalk:true},(c,P,t)=>{
    const against=c.voteOf(P.B.id)?.id===P.A.id;
    return [
      ['A','I know you\'re getting a hundred of these. I just need to hear it from you. // I\'m going to ask the question you\'re sick of hearing: where are you at?'],
      ['B',t==='close'?'Come here. It\'s okay. Ask. // It\'s okay. I\'ll tell you the truth.':'I figured we\'d have this talk. Go ahead. // Yeah. I\'ve been expecting this.'],
      ['A','Are you voting to keep me? Just say it. // I need to know. Yes or no.'],
      ['B',against?(t==='close'?'I can\'t, and I hate it. I\'m not going to lie to you. I think I\'m voting you out. // I\'m so sorry. I want to be on your side, but I think I\'m going the other way.':t==='tense'?'I haven\'t made a final decision. // I\'m still deciding. That\'s the most honest answer I\'ve got.':'I\'m going to be honest, I\'m leaning the other way. // I don\'t think I can say yes right now.'):(t==='close'?'You have my vote. Done. // Yes. You\'ve got me. You don\'t have to worry about me.':'I\'m leaning your way. I\'m not locking in until the end, but that\'s where I\'m at. // I\'m planning on keeping you, yeah.')],
      ['A',against?'Okay. I appreciate you being honest, even though it hurts. // Okay. Thank you for telling me straight.':'Thank you. That means everything. // Okay. Thank you. I mean it.'],
      ['B',against?'I wish it was different. // I\'m sorry. I really am.':'Just don\'t let anybody scare you into changing it. // Same here. Nobody flips me.']
    ];
  });
  S('campaign-vote-b','strategy','nomvoter',['Bedroom','Backyard — Patio','Kitchen','Bathroom'],{when:c=>c.vetoDone&&c.hasNoms&&c.hasEviction&&VOTE_DAYS.includes(c.day),voteTalk:true},(c,P,t)=>{
    const against=c.voteOf(P.B.id)?.id===P.A.id;
    return [
      ['A','Can I give you my pitch? It\'ll be quick, I swear. // I\'m going to try something different. No begging. Just the facts.'],
      ['B','Okay. Go. // Sure. I\'m listening.'],
      ['A','If I stay, I\'m not a threat to you. I\'m somebody you can work with. // Keep me, and you have a loyal vote for the rest of the game. That\'s real.'],
      ['B',against?(t==='tense'?'I hear you. It doesn\'t change my mind. // It\'s a good pitch. I\'m still leaning the other way.':'You\'re making a good case. I just don\'t think I can do it. I\'m sorry. // That\'s fair. But my head\'s somewhere else.'):(t==='close'?'You don\'t even have to pitch me. You\'re my vote. // I\'m with you. I\'ve been with you.':'That\'s a solid pitch. I\'m on your side right now. // You\'ve got me thinking you\'re right.')],
      ['A',against?'I figured. I wanted to say it anyway. // Okay. Thank you for telling me straight.':'Thank you. That\'s all I needed. // That means more than you know.'],
      ['B',against?'No hard feelings, okay? // I really hope it doesn\'t change anything between us.':'Don\'t let it get out. // Just don\'t tell anybody I said that yet.']
    ];
  });
  S('campaign-vote-c','strategy','nomvoter',['Backyard — Hammock','Bedroom','Living Room'],{when:c=>c.vetoDone&&c.hasNoms&&c.hasEviction&&VOTE_DAYS.includes(c.day),voteTalk:true},(c,P,t)=>{
    const against=c.voteOf(P.B.id)?.id===P.A.id;
    return [
      ['A','Hey. I\'m not here to pitch. I just want to say I\'ve really valued our time in here. // I wanted to talk before everything gets crazy.'],
      ['B','Same. That\'s why this is so hard. // Me too. I wasn\'t looking forward to this.'],
      ['A','Whatever you do on Thursday, I want you to know I\'m not going to hold it against you. // I\'m going to ask just once: where are you?'],
      ['B',against?(t==='close'?'I\'m going to be honest, and I\'m sorry: it\'s not going to be you who stays. // I can\'t lie to you. I think I\'m voting you out.':'I\'ve got to be honest. I haven\'t made up my mind, and I\'m leaning against it. // I\'m not there yet.'):(t==='close'?'I\'m keeping you. I\'m not even going to think about it. // You\'re staying. Done.':'I think you\'re staying, from where I\'m sitting. // I\'m going to keep you.')],
      ['A',against?'Thank you for not lying. I mean it. // I\'d rather know.':'You just made my whole day. Thank you. // Okay. I\'ll try to breathe.'],
      ['B','Come here. // Whatever happens, we\'re friends.']
    ];
  });
  S('vote-count','strategy','close',['Bedroom','Bathroom','Backyard — Patio'],{when:c=>c.vetoDone&&c.hasNoms&&c.hasEviction&&VOTE_DAYS.includes(c.day),needOut:true},[
    ['A','Okay. Let\'s count. Out loud, quietly. // I did a count in my head and it keeps coming out the same way.'],
    ['B','Go. Who\'s locked? // I\'ve got one too. Tell me yours first.'],
    ['A','I think {goer} is in trouble. It feels like the house has already made up its mind. // I think {goer} is going. I\'ve talked to enough people to feel that.'],
    ['B','I\'m not so sure. {stayer} has been pretty quiet, which usually means something\'s happening. // It\'s close. I wouldn\'t call it yet.'],
    ['A','If I\'m wrong, we need to know now. // That\'s why I wanted to talk to you.'],
    ['B','Let\'s check with two more people, then regroup. // I\'ll talk to someone tonight and let you know.'],
    ['A','Okay. Keep a poker face. // Perfect. We act normal.']
  ]);
  S('vote-count-b','strategy','close',['Bedroom','Backyard — Hammock','Bathroom'],{when:c=>c.vetoDone&&c.hasNoms&&c.hasEviction&&VOTE_DAYS.includes(c.day),needOut:true},[
    ['A','Okay, I need you to tell me if I\'m crazy. // Do you want to hear the math I\'ve been doing in my head?'],
    ['B','You\'re not crazy. Go. // I\'ve been dying for somebody to ask me.'],
    ['A','If it\'s {goer} versus {stayer}, I keep coming out with {goer} leaving. // It\'s looking like {goer} is in trouble, no matter how I count it.'],
    ['B','I\'ve got it a little different. I think it\'s closer than people say. // I\'ve heard that. But I\'ve also heard a couple people are wavering.'],
    ['A','Who\'s wavering? // That changes things. Who?'],
    ['B','I\'d rather not say. I\'m not sure yet. // I\'ll tell you once I\'m sure.'],
    ['A','Fair. Just tell me before Thursday. // Okay. Tell me the second you know.']
  ]);
  S('vote-intent','strategy','close',['Bedroom','Bathroom','Backyard — Patio'],{when:c=>c.vetoDone&&c.hasNoms&&c.hasEviction&&['Wednesday','Thursday-pre-eviction'].includes(c.day),needVote:true},[
    ['A','I\'m telling you this because I trust you. I\'m voting {vt}. // Just so you know where I stand, I\'m going with {vt}.'],
    ['B','Okay. That\'s what I figured. // Alright. I\'m glad you told me.'],
    ['A','Does that mess anything up for you? // Is that going to be a problem?'],
    ['B','Not for me. I\'ll still be on your side. // It\'s a lot to think about, but no. We\'re good.'],
    ['A','Cool. I just didn\'t want you hearing it from somebody else. // Thanks. I\'m trying to be straight with people, even when it\'s hard.'],
    ['B','I appreciate that. Let\'s go play it out.']
  ]);
  S('vote-intent-b','strategy','close',['Backyard — Patio','Bedroom','Kitchen'],{when:c=>c.vetoDone&&c.hasNoms&&c.hasEviction&&['Wednesday','Thursday-pre-eviction'].includes(c.day),needVote:true},[
    ['A','Real quick, because I don\'t want to blindside you. I\'m voting {vt}. // I made up my mind. It\'s {vt}.'],
    ['B','Thanks for telling me. I appreciate it. // Okay. I figured. Thanks for not hiding it.'],
    ['A','I wanted you to hear it from me and not from somebody in the hallway. // I know it might not be what you wanted.'],
    ['B','It\'s fine. We\'re still good. // It\'s a game. We both know that.'],
    ['A','Just checking. I\'d never want this to get weird. // Okay. That\'s a relief.']
  ]);
  S('alliance-meet','alliance','alliance',['Bedroom','Backyard — Patio','Bathroom','Storage Room'],{noNoms:true,when:c=>c.alliances.length>0},(c,P)=>[
    ['A','Okay, everybody, close the door. Quick check-in about {ally}. // Let\'s keep this short. {ally}, everybody good?'],
    ['B','I\'m good. Is everybody on the same page for the week? // I\'m good, but I want to make sure none of us are being picked off.'],
    ['C','I haven\'t heard anything. But I also don\'t think we should get comfortable. // I\'m hearing a lot of nonsense out there. We should compare notes.'],
    ['A','That\'s why I called this. If one of us hears something, we say it right here. // Agreed. No secrets in this group.'],
    ['B',c.hasNoms?'What about {noms}? Does anybody know how they\'re going to play it? // What\'s the plan with this week\'s nominees?':'What\'s the plan for the week, then? // Does anybody have a read on what happens next?'],
    ['C','I think it depends on who wins the veto. We shouldn\'t lock in anything yet. // I think we wait. Let the week play out.'],
    ['A','Fine. But no side deals without telling the group. // Okay. But if anyone gets nervous, say so.'],
    ['B','Deal. // Group promise. We\'re solid.'],
    ['C','Solid. Now somebody leave first so it doesn\'t look weird.']
  ]);
  S('alliance-hoh','alliance','alliance',['HOH Room'],{when:c=>c.hoh&&!c.hasNoms&&c.hohNoms.length>=2&&c.alliances.some(x=>x.members.some(m=>m.id===c.hoh.id)&&x.members.length>=3),hohAlliance:true,noHohNoms:true},[
    ['A','Thanks for coming up, guys. This stays in here. // Okay, close the door. I want honest opinions.'],
    ['B','Congrats again. Seriously. What\'s the plan? // Okay, you have the power now. What do you need from us?'],
    ['A','I\'m not nominating anyone from {ally}. That\'s a promise. // I want to keep the group safe. No one from {ally} goes up.'],
    ['C','That\'s all we needed to hear. // I appreciate that. Thank you.'],
    ['A','But somebody has to go up. What are you hearing about {hn1} and {hn2}? // Who\'s the biggest threat to us, outside of {ally}?'],
    ['B','I\'ve heard a couple things about {hn1}. Not a lot. // I think {hn2} is flying under the radar.'],
    ['C','Whichever way you go, we\'ll back you. // We\'ve got your back.'],
    ['A','Good. Nobody tells anyone about this. // Thank you. Now go act normal.']
  ]);
  S('alliance-hang','alliance','alliance',['Backyard — Patio','Backyard — Pool','Living Room'],{when:c=>c.alliances.length>0&&c.minute>=T(12)},[
    ['A','I\'m just saying, this is my favorite group in the house. // Okay, tell me I\'m not the only one who loves this group.'],
    ['B','You\'re not. {ally} for life. // Aw, stop. Okay, yes, me too.'],
    ['C','Honestly, if one of us makes it to the end, we all win a little. // Can we please not get emotional? I just did my makeup.'],
    ['A','No game talk. Just us. Dumb stories only. // New rule: whoever tells the best story gets the best bed.'],
    ['B','Oh, I have a good one. // Okay, I\'m starting. You\'re going to love this.'],
    ['C','This is the best part of the day. // I will remember this when I\'m out of here.']
  ]);
  S('alliance-protect','alliance','allynom',['Bedroom','Backyard — Patio','Bathroom'],{when:c=>c.hasNoms&&!c.vetoDone,needAllyNom:true},[
    ['A','I\'m on the block. I need to know where {ally} stands. // Okay, I\'m up. And I need you guys to be straight with me.'],
    ['B','We\'re with you. Nobody in {ally} is voting you out. // I\'ll say it plain: we\'re not letting this happen.'],
    ['C','We can\'t get distracted. Let\'s win the veto and make this easy. // If you win the veto, great. If not, we count votes.'],
    ['A','What if somebody flips? // I\'m scared somebody in this group is going to get scared.'],
    ['B','Then we deal with it. But we\'ll know before it matters. // We\'ll all be on the same page. Nobody flips.'],
    ['C','Right. Now everybody act normal. // Let\'s not whisper in the same room all day.']
  ]);
  S('alliance-hoh-friction','drama','allyhohnom',['HOH Room','Bedroom','Backyard — Patio'],{fx:{tense:.6},when:c=>c.hasNoms&&!c.vetoDone,needAllyHohNom:true},[
    ['A','So we\'re in {ally} together and you still put me on the block. // I need to understand something. I\'m in your alliance and I\'m up.'],
    ['B','It\'s not about the alliance. It\'s about this week. // I know how it looks. I had to make a decision.'],
    ['A','That\'s not a good enough answer. // Do you realize what that tells everybody else about us?'],
    ['B','It tells them nothing. They don\'t know anything. // I\'m going to make it right. You\'re not the target.'],
    ['A','Then why am I sitting there? // I want to believe you. I\'m trying.'],
    ['B','Because I need the house to think it\'s real. Trust me. // Give me a couple of days.'],
    ['A','Two days. After that, I need results. // Okay. But if I go, we\'re done.']
  ]);
  S('nominees-together','strategy','nompair',['Bedroom','Backyard — Patio','Bathroom','Kitchen'],{when:c=>c.noms.length>=2&&!c.vetoDone,needTwoNoms:true},(c,P,t)=>[
    ['A',t==='tense'?'So. Here we are. Sitting next to each other. // I guess we\'re both in the same boat.':'I can\'t believe we\'re both up here. This is the worst. // Of everybody, it\'s you and me. Wow.'],
    ['B',t==='tense'?'I\'m not going to pretend we\'re friends. // Don\'t start. I\'m not going to be nice just because we\'re stuck.':'I know. I wish it weren\'t you. // I\'m so sorry. I wanted it to be anybody else.'],
    ['A',t==='tense'?'I\'m not going to fight you. I\'m going to win the veto. // Fine. May the best person win.':'Whatever happens, I\'m not going to be mad at you. // Whatever happens, I want you to know I\'m rooting for you.'],
    ['B',t==='tense'?'Good luck with that. // We\'ll see about that.':'Me too. I mean it. // Thank you. That means everything.'],
    ['A','We should both campaign. If the vote\'s close, it matters. // I\'ll start with the people I trust. You do the same.'],
    ['B','Okay. Don\'t trash me, though. // Deal. No dirty tricks.']
  ]);
  S('target-whisper','strategy','close',['Bathroom','Bedroom','Backyard — Patio'],{x:'disliked',when:c=>c.week>=2&&c.count>=6},[
    ['A','Can I say something that stays between us? // Okay, between you and me, what\'s your read on {X}?'],
    ['B','Always. // Go ahead. You know I don\'t talk.'],
    ['A','I think {X} is a bigger threat than anyone\'s admitting. // I\'m starting to think {X} is playing a way better game than we think.'],
    ['B','I\'ve thought that too. {X} is always one step ahead. // Honestly, yes. And nobody\'s watching it.'],
    ['A','If I get the chance, I\'d like to deal with that. // I\'m not saying anything yet. Just keep it in mind.'],
    ['B','I\'m with you. When the time comes, just tell me. // Noted. I\'ll watch for it.']
  ]);
  S('rumor-mill','strategy','crowd',['Living Room','Kitchen','Backyard — Patio'],{size:[4,7],autoChorus:true,cluster:true,when:c=>c.week>=2&&c.count>=6&&c.hasNoms},[
    ['A','So I heard something and I don\'t love it. // Okay, I don\'t want to start anything, but I heard people saying things about the vote.'],
    ['B','What did you hear? // From who? Because everybody\'s making stuff up.'],
    ['C','Everybody\'s paranoid. Nobody knows anything. // I think we\'re all hearing the same three rumors.'],
    ['A','I\'m just saying, if it\'s true, it changes a lot. // It\'s probably nothing. But I wanted to say it.'],
    ['B','Then let\'s not freak out until we have something real. // We\'re all going to talk to each other tomorrow.'],
    ['C','Agreed. No panic tonight. // Okay. Everybody breathe.']
  ]);
  S('endgame','strategy','close',['Bedroom','Backyard — Patio','Bathroom'],{when:c=>c.count<=7,needEndgame:true},[
    ['A','We have to start talking about the end. It\'s so close. // I know this is risky, but we\'ve got to have the final three conversation.'],
    ['B','I know. I think about it every night. // Okay. Say it. What are you thinking?'],
    ['A','You and me and one more. And I\'ll tell you who I\'d want. // I want to take you. I just need to know you\'d take me.'],
    ['B','I would. But I need to look at the whole picture. // I\'ve got to consider the jury. They\'re going to vote.'],
    ['A','That\'s fair. I wouldn\'t want you to be stupid about it. // I just don\'t want to be the one sitting next to somebody who can\'t lose.'],
    ['B','Whatever happens, I want us in the end. // We\'ll make it work. Just keep telling me the truth.'],
    ['A','Always. Okay. Now we need to survive this week. // Same.']
  ]);
  S('jury-talk','strategy','any',['Bedroom','Backyard — Patio','Living Room'],{when:c=>c.count<=12&&c.count>=6,needJury:true},[
    ['A','Do you ever think about the jury? Who\'s going to be bitter and who\'s going to forgive? // Everyone leaving now is going to the jury house. That\'s a real thing.'],
    ['B','Honestly, I try not to. It makes me stressed. // I think about it every single night.'],
    ['A','I just want to make sure I\'m not making enemies I\'ll have to answer to later. // I want people to respect how I play.'],
    ['B','That\'s the smart way to think. Don\'t burn bridges unless you have to. // Bitterness is real. People remember how they went out.'],
    ['A','Agreed. Be kind on the way out. // Let\'s try to be good to everyone.']
  ]);
  S('plan-hoh','strategy','close',['Bedroom','Backyard — Patio'],{when:c=>c.week>=2&&c.day!=='Thursday'},[
    ['A','If I win HOH next week, what\'s the plan? // Can I be real? I\'ve already started planning for next week.'],
    ['B','I love the confidence. What do you have? // Go. I\'m listening.'],
    ['A','I\'d want to go after somebody people don\'t expect. Break up the pairs. // I\'d keep people guessing. Never do the obvious thing.'],
    ['B','That makes sense. You\'d have my vote on that. // As long as it isn\'t me or my friends, I\'m on board.'],
    ['A','It won\'t be you. I promise. // Okay. I\'ll remember that.']
  ]);
  S('hoh-safe-friend','strategy','hohsafe',['HOH Room','Backyard — Patio','Bedroom'],{when:c=>c.hoh&&!c.hasNoms&&c.hohNoms.length>=2},[
    ['A','Hey, come here for a second. I want you to hear something from me. // I\'m going to say this once. You don\'t have to worry about me this week.'],
    ['B','Okay. That\'s a nice thing to hear. // Really? Because everybody\'s freaking out.'],
    ['A','I\'m not putting you up. You have my word. // You\'re not on my list. I need you to know that.'],
    ['B','Thank you. That means a lot. I\'ll keep it quiet. // I\'ll take it. But you know I\'m going to ask you again tomorrow.'],
    ['A','Ask all you want. I mean it. // Please do. I like being asked.'],
    ['B','Thank you. I won\'t forget it. // You\'re the best. Seriously.']
  ]);

  /* ===== scenes tied to specific simulator events ===== */
  S('prev-evict-react','react','any',['Living Room','Kitchen','Bedroom','Backyard — Patio'],{when:c=>!!c.prevOut&&c.day==='Thursday'&&c.minute<T(25)},[
    ['A','I still can\'t believe {out} is gone. // That was so weird, watching {out} walk out that door.'],
    ['B','I know. The house already feels different. // It hasn\'t sunk in yet. I keep expecting {out} to walk in.'],
    ['A','Did you see the votes? Some of those surprised me. // I\'m still mad about how some people voted.'],
    ['B','Me too. People are not who they say they are. // That\'s the game. People don\'t say who they\'re voting for until they\'re standing there.'],
    ['A','It\'s going to be a long week. // And now a new HOH. Everybody\'s going to be scrambling.'],
    ['B','Let\'s just keep our heads down tonight. // Come on, let\'s grab food. I can\'t think on an empty stomach.']
  ]);
  S('prev-evict-react-b','react','any',['Living Room','Bedroom','Backyard — Patio'],{when:c=>!!c.prevOut&&c.day==='Thursday'&&c.minute<T(25)},[
    ['A','The room feels so quiet without {out}. // I keep looking over at {out}\'s bed.'],
    ['B','I know. It\'s so strange. One minute they\'re here, the next minute they\'re gone. // Same. It still doesn\'t feel real.'],
    ['A','Did you see the way everyone reacted when the votes came out? // I wasn\'t expecting some of those votes.'],
    ['B','It was like a movie. Half the house looked guilty. // Honestly, that\'s going to be a topic for the next three days.'],
    ['A','Do you think {out} knew? // I hope {out} isn\'t too mad at me.'],
    ['B','I think {out} knew the whole time. It\'s the game. // We\'ll all find out how we feel in a few weeks.']
  ]);
  S('prev-evict-react-c','react','any',['Kitchen','Living Room','Backyard — Patio'],{when:c=>!!c.prevOut&&c.day==='Thursday'&&c.minute<T(25)},[
    ['A','I\'m weirdly hungry after all that. Does anybody else want to eat? // I need food. Evictions make me starving.'],
    ['B','I can\'t eat. My stomach\'s doing flips. // I can always eat. It\'s my coping mechanism.'],
    ['A','It\'s so weird that {out} is gone and we\'re just standing here making sandwiches. // Okay, but {out} would want us to eat. Probably.'],
    ['B','Ha, that\'s true. {out} always had snacks. // I\'m going to miss {out}\'s terrible jokes.'],
    ['A','To {out}. // Okay, a moment of silence. Then we eat.']
  ]);
  S('new-hoh-reaction','react','any',['Living Room','Kitchen','Backyard — Patio','Bedroom'],{when:c=>c.hoh&&c.day==='Thursday'&&!c.hasNoms,hohNotInScene:true},[
    ['A','So {hoh} won. How do we feel about that? // {hoh} is HOH. Okay. Okay. Breathe.'],
    ['B','Honestly? It could be worse. // It\'s a roll of the dice. We\'ll know by tomorrow.'],
    ['A','I need to get in with {hoh} before anybody else does. // I\'m going to go congratulate {hoh} and see what the vibe is.'],
    ['B','Don\'t be too obvious. // Everyone\'s going to do that. Wait a bit.'],
    ['A','You\'re right. I\'ll be chill. // Fine, but I\'m not waiting long.'],
    ['B','Go get some food, calm down, and talk to {hoh} tomorrow.']
  ]);
  S('new-hoh-reaction-b','react','any',['Living Room','Kitchen','Bedroom'],{when:c=>c.hoh&&c.day==='Thursday'&&!c.hasNoms,hohNotInScene:true},[
    ['A','Okay, who thinks {hoh} is going to be the most dangerous HOH we\'ve had? // So how bad is it that {hoh} won?'],
    ['B','Depends who you ask. If you ask me, it\'s fine. // Honestly? I think it\'s a wide-open week.'],
    ['A','I don\'t know what\'s going through {hoh}\'s head. That\'s the problem. // Nobody can read {hoh}.'],
    ['B','Let\'s see what happens tomorrow. Nobody does anything tonight. // Don\'t over-think it. We have a night to sleep on it.'],
    ['A','I\'m going to over-think it anyway. // I\'m going to be up all night.']
  ]);
  S('hoh-celebrates','social','hoh',['HOH Room'],{when:c=>c.hoh&&c.day==='Thursday'&&c.minute<T(24)},[
    ['A','Come see the room! Look at this! There\'s a whole wall of photos! // Okay, I\'m obsessed with this room already.'],
    ['B','I love this. You totally earned it. // It\'s huge. Ugh, I\'m jealous. I\'ll sleep on the floor if you let me.'],
    ['A','I need a minute to think before I decide anything. For now, I just want to enjoy it. // Everyone\'s going to be so nice to me this week. I know it. It\'s still fun.'],
    ['B','Enjoy it. You deserve it. // Take a picture of it. For when we\'re out.'],
    ['A','I wish I could have shown my family. // This is the coolest thing that\'s ever happened to me.']
  ]);
  S('hoh-celebrates-b','social','hoh',['HOH Room'],{when:c=>c.hoh&&c.day==='Thursday'&&c.minute<T(24)},[
    ['A','Okay, tour time. Look at the bed. LOOK at it. // Do you want to see the best part? The little basket of treats.'],
    ['B','I\'m jealous and also proud. // This is not fair. I want to live here.'],
    ['A','I almost fell off the stairs. Twice. // I was shaking so much when I won I almost couldn\'t read the letter.'],
    ['B','That\'s the best. We\'ll remember that. // I\'m really happy for you. It was a great comp.'],
    ['A','Okay, but I need to think about the week. It\'s a lot. // I know I should be thinking, but I just want to sit on this bed.'],
    ['B','Sit. Enjoy it. Tomorrow\'s a new day. // You\'ve earned five minutes of just being happy.']
  ]);
  S('vote-confront','drama','prevvote',['Kitchen','Backyard — Patio','Bedroom','Living Room'],{when:c=>!!c.prevOut&&c.prevVotes.length>0&&(c.day==='Thursday'||c.day==='Friday'&&c.minute<T(13)),needPrevVote:true},[
    ['A','Can I ask you something and you tell me the truth? Did you vote to send {out} home? // I want to talk about last night\'s vote.'],
    ['B','Yeah. I did. I\'m not going to lie. // Why, what did you hear?'],
    ['A','I just thought you were closer to {out} than that. // I thought we were on the same page.'],
    ['B','It wasn\'t personal. It was what was best for my game. // I made the call that made the most sense for me.'],
    ['A','I understand that. I\'m just trying to figure out where I stand with you. // Fine, but I\'m not going to pretend it doesn\'t sting.'],
    ['B','You stand fine with me. That\'s a separate thing. // I get it. If it helps, I wasn\'t looking forward to it.'],
    ['A','Okay. Let\'s keep it honest from here. // We\'ll see. Actions from now on.']
  ]);
  S('vote-thanks','strategy','prevvote',['Kitchen','Backyard — Patio','Bedroom'],{when:c=>!!c.prevOut&&c.prevVotes.length>0&&c.day==='Thursday',needPrevVote:true,sameVote:true},[
    ['A','I\'m glad we saw it the same way last night. // Hey, I noticed we both voted the same way on {out}.'],
    ['B','Same. It was kind of obvious. // Yeah. I figured we would.'],
    ['A','It\'s good to know somebody else in here thinks the same way. // It\'s nice to know I\'m not alone.'],
    ['B','Let\'s stay in touch about the next one. // That\'s a good sign for us. Let\'s keep talking.'],
    ['A','Agreed. We should talk more this week. // Definitely. I\'ll find you tomorrow.']
  ]);
  S('returnee-back','react','any',['Living Room','Kitchen','Backyard — Patio'],{when:c=>!!c.returnee&&c.day==='Thursday',needReturnee:true},[
    ['A','Is it just me or is it weird that {returnee} is back? // I still can\'t get over that {returnee} walked back in.'],
    ['B','It\'s so weird. They know everything we said about them. // I thought it was a joke when {returnee} came through the door.'],
    ['A','What do you think {returnee} knows? // Do you think {returnee} is mad?'],
    ['B','If I were {returnee}, I\'d be furious. I\'d be coming for people. // I think {returnee} is going to play differently now.'],
    ['A','Great. So we\'ve got to be nice to someone we sent out the door. // That\'s going to be a mess.'],
    ['B','Just be careful what you say. Everyone\'s a target now.']
  ]);
  S('returnee-cam','cam','solo',['Bedroom','Backyard — Lounge chairs'],{when:c=>!!c.returnee&&c.day==='Thursday'&&c.minute<T(25),isReturnee:true},[
    ['A','I can\'t believe I\'m back in this house. I thought it was over. // I\'m back. I\'m actually back. I\'m going to go slow and listen to everything.'],
    ['A','I\'m not going to go in guns blazing. I\'m going to watch, listen, and figure out who actually had my back. // Everybody\'s smiling at me. I know they\'re nervous.'],
    ['A','This is a second chance, and I\'m going to play like it. // I have nothing to lose now.']
  ]);
  S('toad-complain','fun','group',['Living Room','Kitchen','Backyard — Patio'],{when:c=>c.toads.length>0,needToad:true},[
    ['A','I\'m wearing a toad costume. I\'m a grown adult in a toad costume. // Can we talk about the fact that I am a frog right now?'],
    ['B','Ribbit. // You make a convincing toad, honestly.'],
    ['A','Don\'t. I swear to God. This is humiliating. // This thing is so hot. I\'m sweating through it.'],
    ['B','Somebody in this house made a deal, that\'s the only reason. // Big Brother doesn\'t do this for no reason.'],
    ['A','I hope whoever did it is happy. I\'ll find out. // It\'s fine. I\'ll make it a feature. Watch me.'],
    ['B','Embrace it. You\'re the star of the house. // You look amazing. Can you hop?'],
    ['A','I\'m not hopping. // Fine. One hop. Don\'t film it.']
  ]);
  S('hex-aftermath','react','any',['Living Room','Kitchen','Bedroom'],{when:c=>!!c.prevHexUser&&c.day==='Thursday',needHex:true},[
    ['A','I can\'t get over last night. {hexuser} just stopped the eviction. // Okay, what just happened? {hexuser} stopped the whole thing?'],
    ['B','I\'ve never seen anything like it. Everybody just stood there. // I nearly fell over. Nobody was supposed to leave and nobody did.'],
    ['A','So what does {hexuser} know that we don\'t? // How long did {hexuser} have that?'],
    ['B','Who knows. Probably a while. Which is scary. // That\'s what scares me. Someone has been carrying that around.'],
    ['A','From now on everyone\'s a suspect. // I\'m going to be looking at everyone differently.'],
    ['B','Same. Be careful what you say.']
  ]);
  S('self-evict-react','react','any',['Living Room','Bedroom','Kitchen'],{when:c=>!!c.selfEvicted&&c.day==='Friday',needSelf:true,hohNotInScene:true},[
    ['A','I can\'t believe {selfev} just walked out. Like, left. // So {selfev} is gone? Just like that?'],
    ['B','I know. I didn\'t see it coming at all. // I\'m in shock. Nobody even said goodbye.'],
    ['A','What does that mean for the nominations? // Was it because of the nominations? I feel awful.'],
    ['B','It means {hoh} has to name a replacement now. // I think {selfev} just couldn\'t take it anymore.'],
    ['A','This game is crazy. // Poor {selfev}. I hope everything\'s okay.'],
    ['B','Me too. Let\'s just make sure we\'re safe. // We should talk to {hoh} before the replacement.']
  ]);
  S('entry-newbie','react','any',['Living Room','Kitchen','Backyard — Patio'],{when:c=>!!c.W.entry&&c.day==='Thursday'&&c.minute<T(25),needEntry:true},[
    ['A','So, {entrant}. You walk in last and now you\'re deciding who\'s safe. // I\'m kind of obsessed that {entrant} just walked in and everything changed.'],
    ['B','Honestly, I\'m so confused. How does that even work? // I can\'t decide if it\'s great or terrible.'],
    ['A','I like {entrant}. But I don\'t know what to make of that. // I don\'t trust anyone who has that much power.'],
    ['B','Me neither. Let\'s see where it goes. // Let\'s be nice to {entrant}. For now.']
  ]);
  S('bracelet-chat','react','any',['Bedroom','Backyard — Patio','Living Room'],{when:c=>!!c.W.bracelets&&c.week===1&&c.day==='Thursday'&&c.minute<T(25),needBracelets:true},[
    ['A','So some people got bracelets and some people didn\'t. That\'s going to leave a mark. // That whole bracelet thing was brutal.'],
    ['B','I know. It basically split the house in half. // I can\'t stop thinking about who got one and who didn\'t.'],
    ['A','I\'m not mad. But I\'m going to remember. // Do you think it\'s because of first impressions?'],
    ['B','Probably. First impressions are everything. // I don\'t know. I just hope it doesn\'t come back on us.']
  ]);
  S('temp-react','react','any',['Living Room','Kitchen','Backyard — Patio'],{when:c=>c.tempCompDone&&c.tempWinner&&c.tempLoser&&c.day==='Friday'&&c.minute<T(19),needTemp:true,hohNotInScene:true},[
    ['A','So {tempwin} won the competition and is safe. And {temploser} is going up. // That competition was brutal. {tempwin} is immune and {temploser} is a nominee.'],
    ['B','I feel terrible for {temploser}. That\'s a nightmare. // {tempwin} looked so calm. I\'m jealous.'],
    ['A','Do you think {hoh} will go after {temploser} too? // This changes everything about the nominations.'],
    ['B','It definitely changes the math. We\'ll see. // At least {hoh} only has to put up two others.'],
    ['A','I\'m just glad it wasn\'t me. // I\'m too nervous to even think about it.']
  ]);

  /* ===== cam talks: a houseguest alone with the camera ===== */
  S('firstpress-cam','cam','solo',['Bedroom','Bathroom'],{when:c=>c.week===1&&c.day==='Thursday'&&!!c.W.firstPress,isFirstPress:true},[
    ['A','I took the money. I\'m not going to lie, it feels good and terrible at the same time. // I\'ve got $25,000 in my back pocket and I can\'t tell anybody.'],
    ['A','I had to sit out the first HOH. I tried to act like it was my choice. I\'m not sure anyone bought it. // The second I walked in here, I became a target. That\'s just how it is.'],
    ['A','I\'m playing smart. I\'m going to stay friendly and not give anyone a reason to look at me. // The money doesn\'t mean anything if I\'m the first one out the door.']
  ]);
  S('den-cam','cam','solo',['Bedroom','Bathroom','Storage Room'],{when:c=>!!c.W.den&&c.day==='Friday'&&c.minute>=T(10)&&c.minute<T(15),isDenHolder:true},(c)=>{
    const p=c.W.den.powerId;
    return [
      ['A',p==='pendant'?'I took the Pendant of Protection. I\'m safe for the next three evictions, but somebody else is cursed because of me. // The Pendant is mine. Nobody can know. If they find out, I\'m done.':p==='ring'?'I took the Ring of Replacement. And three people had to put on toad costumes because of me. That\'s a lot of guilt. // I\'ve got the ring. I can swap myself into the veto. And three people are wearing toad costumes because of me.':'I have the Halting Hex. I can stop an eviction. Do you know how much power that is? // I took the Halting Hex. I can stop an eviction. And that\'s all I\'m going to say.'],
      ['A','The hard part is acting normal. Everyone\'s going to ask me questions. // I just have to stay calm and keep it quiet.'],
      ['A','I\'m telling nobody. Not even the people I trust. // This is the biggest secret I\'ve ever kept.']
    ];
  });
  S('curse-cam','cam','solo',['Bedroom','Bathroom'],{when:c=>!!c.W.den&&c.W.den.powerId==='pendant'&&c.day==='Friday'&&c.minute>=T(10)&&c.minute<T(15),isCursed:true},[
    ['A','I\'ve been cursed. At some point in the next three weeks, I have to put myself up as a third nominee. // Big Brother told me I have to volunteer as a third nominee in one of the next three weeks.'],
    ['A','I can\'t say anything. If I do, they\'ll know there\'s a Den and that somebody took something. // I don\'t even know who did this to me. That\'s the worst part.'],
    ['A','I\'ll just keep making friends and hope the nominations don\'t line up wrong. // The only thing I can do is win HOH and hope.']
  ]);
  S('tree-cam','cam','solo',['Bedroom','Bathroom','Storage Room'],{when:c=>!!c.W.tree&&c.day==='Friday'&&c.minute>=T(10)&&c.minute<T(15),isTreeHolder:true},(c)=>{
    const p=c.W.tree.powerId;
    const line={'save-friend':'I took the apple and got Save a Friend. I\'m going to keep my word with the person I save.','second-veto':'I took the apple. I got a second veto. A second veto! Nobody has any idea.','eliminate-two-votes':'I picked the apple and I can take out two votes at the eviction. That changes everything.','bounty':'I took the apple and now there\'s a bounty on my head. Five thousand dollars to whoever evicts me. Great.','no-next-hoh':'I took the apple and I can\'t play in the next HOH. I\'ve got to make sure that doesn\'t sink me.'}[p]||'I took the apple. I\'m keeping it to myself.';
    return [['A',line],['A','I can\'t tell anybody. I\'ve just got to play it cool. // Nobody knows and I\'d like to keep it that way.']];
  });
  S('hex-cam','cam','solo',['Bedroom','Bathroom'],{when:c=>c.hasEviction===false&&!!c.W.hex&&c.day==='Thursday-pre-eviction',isHexHolder:true},[
    ['A','It\'s eviction day and my stomach is in knots. I know exactly what I\'m about to do. // I know something nobody else in this house knows. And I\'m not going to be able to hide my face.'],
    ['A','Nobody\'s going to believe it. But this is my game. // Tonight is going to be wild.']
  ]);
  S('cam-hoh-post','cam','solo',['HOH Room'],{when:c=>c.hasNoms&&c.hoh&&!c.vetoDone&&c.day!=='Thursday'&&c.hohNoms.length>=2,hohIsA:true},(c)=>[
    ['A',c.backdoorTarget?'I put up {hn1} and {hn2}, but my real target is {bd}. I need one of them to win the veto, or I need the veto used so I can put {bd} on the block. It\'s risky. // The nominations are {hn1} and {hn2}, but I\'m really after {bd}. I need the veto to go my way.':'The nominations are {hn1} and {hn2}. I made the decision and I\'m going to stand on it. // I put {hn1} and {hn2} on the block. That\'s my plan, and I\'m not changing it unless something huge happens.'],
    ['A','Now I just have to survive the week. Everyone\'s going to hate me for a couple days. // It\'s a lot of pressure, but I like it.'],
    ['A','I\'m sleeping with one eye open. // The room feels less fun when you know what you\'ve done to people.']
  ]);
  S('cam-hoh-post-b','cam','solo',['HOH Room'],{when:c=>c.hasNoms&&c.hoh&&!c.vetoDone&&c.day!=='Thursday'&&c.hohNoms.length>=2,hohIsA:true},(c)=>[
    ['A',c.backdoorTarget?'The nominations are {hn1} and {hn2}, but they\'re not the real plan. I want {bd} out, and that has to happen at the veto ceremony. // I put up {hn1} and {hn2}. I\'m hoping the veto gets used so I can get {bd} on the block.':'I put {hn1} and {hn2} on the block. If either of them wins the veto, I\'ll have to figure something out. // {hn1} and {hn2} are on the block. I\'m going to stick with it.'],
    ['A','It\'s weird. Now that I\'ve said it out loud, I feel lighter. And worse. // Telling people was the hard part. Now I just have to wait.'],
    ['A','Ask me again after the veto. // I hope I made the right call.']
  ]);
  S('cam-nominee','cam','solo',['Bedroom','Bathroom','Backyard — Hammock'],{when:c=>c.hasNoms&&!c.vetoDone,nomIsA:true},[
    ['A','I\'m on the block, and honestly, I\'m trying not to cry. // I\'m a nominee. I always said I\'d never be a nominee.'],
    ['A','Everybody\'s being nice to me, which is how I know I\'m in trouble. // I\'ve got to win the veto. That\'s the only plan.'],
    ['A','It\'s fine. I\'m going to fight. I didn\'t come this far to go out like this. // I\'m not going down without a fight.']
  ]);
  S('cam-nominee-b','cam','solo',['Bedroom','Bathroom','Backyard — Lounge chairs'],{when:c=>c.hasNoms&&!c.vetoDone,nomIsA:true},[
    ['A','So this is what being a nominee feels like. It\'s lonely. // I\'m on the block, and I feel like everybody\'s avoiding eye contact.'],
    ['A','I\'m going to do what I always do: be myself and hope that\'s enough. // I\'ve got to talk to everyone. Even the ones who scare me.'],
    ['A','I\'m not ready to go home. Not even close. // Please let me win the veto. Please.']
  ]);
  S('cam-eviction-nerves','cam','solo',['Bedroom','Bathroom','Backyard — Lounge chairs'],{when:c=>c.day==='Thursday-pre-eviction'&&c.hasNoms&&c.hasEviction,nomIsA:true},[
    ['A','It\'s eviction day. My stomach is in knots. I barely slept. // It\'s eviction day, and I\'m trying to stay positive. I\'m not doing a great job.'],
    ['A','I\'ve talked to everybody. I\'ve said everything I could. Now it\'s out of my hands. // There\'s nothing left to say. Either they believe me or they don\'t.'],
    ['A','If tonight is my last night in this house, I want to say I played with heart. // I\'m going to walk into that living room with my head up.']
  ]);
  S('cam-temp','cam','solo',['Bedroom','Bathroom'],{when:c=>c.tempCompDone&&!!c.tempLoser&&!c.vetoDone,isTempLoser:true},[
    ['A','I came in dead last. And now I\'m a nominee. I hate this twist. // I lost the temptation competition, so I\'m on the block, and it\'s not even the HOH\'s decision. That\'s the worst part.'],
    ['A','I need to play like my life depends on it, because it does. // Okay. I\'m going to go win the veto.']
  ]);
  S('cam-mood','cam','solo',['Bedroom','Backyard — Lounge chairs','Bathroom'],{when:any},[
    ['A','I\'m having a day. I\'m tired and I miss my people. // Some days in here are so long. Today is one of them.'],
    ['A','I just want to play my game and go to bed. But I can\'t, because my brain won\'t stop. // I just need a win. Any win.'],
    ['A','Okay. I\'m just going to take a breath and move on. // Tomorrow\'s a new day, right?']
  ]);
  S('cam-paranoid','cam','solo',['Bedroom','Bathroom'],{when:c=>c.week>=2&&c.minute>=T(18)},[
    ['A','Something is going on. I can feel it. People keep stopping their conversations when I come in. // I\'m trying not to be paranoid, but this house is full of whispers.'],
    ['A','I\'m going to be extra careful the next few days. Not give anyone anything to use. // I\'m going to sit back and watch who\'s talking to who.'],
    ['A','If I\'m wrong, great. If I\'m right, I need to know before it\'s too late. // Okay. Deep breath. I\'m fine.']
  ]);
  S('cam-late','cam','solo',['Bedroom','Backyard — Lounge chairs'],{when:late},[
    ['A','It\'s super late and I\'m wide awake. // Everybody\'s asleep, and I\'m just sitting here.'],
    ['A','I think about home a lot at night. My family. My friends. // I\'m proud of myself, though. I made it this far.'],
    ['A','Okay. Time to try to sleep. Goodnight, whoever\'s watching. // Okay. Bed. For real this time.']
  ]);
  S('cam-strategy','cam','solo',['Bedroom','Backyard — Lounge chairs'],{when:c=>c.week>=2},[
    ['A','Here\'s where I am: I have a few people I can trust and a bunch I can\'t read. // My game plan this week is to keep everyone talking to me. People who feel heard don\'t come after you.'],
    ['A','I need to be smart about who I tell what. Everything leaks in this house. // I haven\'t decided yet who to align with, so I\'m just listening.'],
    ['A','If I\'m honest, I\'m a little ahead of where I thought I\'d be. I don\'t want to get cocky. // The longer I stay under the radar, the better.']
  ]);
  S('cam-annoyed','cam','solo',['Bathroom','Bedroom'],{x:'disliked',when:c=>c.week>=2},[
    ['A','{X} is wearing on me. I\'m trying to be nice, but I\'m running out of patience. // If I have to hear one more thing out of {X}, I\'m going to lose it.'],
    ['A','I need to hold it together, because the minute I snap, that\'s the story. // Deep breaths. I can do this.'],
    ['A','It\'s a long game. I\'ll deal with it when it matters. // I\'ll just keep smiling. And stay far away.']
  ]);
  S('cam-praise','cam','solo',['Backyard — Hammock','Bedroom'],{x:'liked',when:any},[
    ['A','I\'m so glad I met {X} in here. It\'s rare to find somebody you click with. // {X} is the best thing that\'s happened to me in this game.'],
    ['A','I\'d be careful, though. Getting too attached is a risk. // The tough part is, one of us might have to go eventually.'],
    ['A','But right now I just want to enjoy it. // I\'ll deal with that later.']
  ]);
  S('cam-showmance','cam','solo',['Bedroom','Backyard — Hammock'],{when:c=>c.week>=1,flirtA:true},[
    ['A','I think I\'m falling for somebody in here. And I have no idea what to do about it. // I like someone in this house. This is exactly what I told myself would not happen.'],
    ['A','It\'s a game and it\'s also real. That\'s the dangerous part. // I don\'t want to make a decision with my heart that costs me my game.'],
    ['A','But I\'d be lying if I said I wasn\'t smiling right now. // Okay, I\'m done. I\'m blushing on camera.']
  ]);

  /* ===== small exchanges that open or close a conversation, so a scene never starts the same way twice ===== */
  const OPENERS=[
    [['A','Hey, you got a sec?'],['B','Yeah, what\'s up?']],
    [['A','Mind if I sit here?'],['B','Go for it. I\'m not doing anything.']],
    [['A','There you are. I\'ve been looking for you.'],['B','Uh-oh. That sounds ominous.']],
    [['A','Can I steal you for a minute?'],['B','Sure. Let me finish this and I\'m yours.']]
  ];
  const CLOSERS=[
    [['A','Okay, I\'m going to go shower.'],['B','Go. I\'ll be here.']],
    [['A','Anyway. I should probably go be social.'],['B','Yeah, same. See you in a bit.']],
    [['A','Thanks for talking. Seriously.'],['B','Anytime.']],
    [['A','Okay, I\'m starving. Come eat with me.'],['B','Yes. Finally. Someone said it.']],
    [['A','Don\'t tell anyone we talked.'],['B','Who would I tell?']],
    [['A','I\'m going to go lie down for a bit.'],['B','Take a nap. You deserve it.']],
    [['A','Alright. Back to the madness.'],['B','Back to the madness.']],
    [['A','Okay. Same time tomorrow?'],['B','Ha. I\'ll bring snacks.']],
    [['A','I\'ll find you later.'],['B','I\'ll be around. I\'m not going anywhere.']],
    [['A','Okay, now I\'m going to go cry in the bathroom.'],['B','Ha! Okay. Kidding. Not kidding.']]
  ];
  const OPEN_OK=new Set(['social','fun','gossip','emotional','flirt']);

  /* ===== personal conversations: each pair goes one step deeper every time they really talk ===== */
  // lvl 0 = barely know each other, 1 = family & childhood, 2 = fears, exes, regrets, 3 = the hard stuff.
  const evening=c=>c.minute>=T(11);
  S('first-real-chat','personal','deep',['Backyard — Patio','Kitchen','Living Room','Backyard — Lounge chairs'],{lvl:0,fx:{depth:0,warm:1},when:any},[
    ['A','We have been living in the same house for how long and I don\'t think we\'ve had one real conversation. // Can I be honest? I realized I don\'t actually know anything about you.'],
    ['B','Ha, you\'re right. We always end up in a group. // That\'s true. It\'s always twelve people talking at once in here.'],
    ['A','So, what was your house like growing up? // Okay, start from the top. What\'s your family like?'],
    ['B','I grew up in {B.house}. Honestly, it shaped everything about me. // I\'m {B.famrole}, which explains a lot about me.'],
    ['A','Okay, that explains so much. // That makes sense. You\'ve got that energy.'],
    ['B','Is that a good thing? // Wait, what kind of energy?'],
    ['A','Good. You\'re comfortable taking up space, but you notice when other people don\'t. // Good. You listen. Most people in here are just waiting for their turn to talk.'],
    ['B','Huh. Nobody\'s ever put it like that. Thank you. // Okay, now I\'m flattered and suspicious.'],
    ['A','Don\'t be suspicious, I\'m just being nice. For once. // I mean it! Okay, your turn. Ask me something.'],
    ['B','What\'s the weirdest thing about you that nobody here knows yet? // Okay, what\'s your family like?'],
    ['A','{A.talent}. That\'s the party trick. It has never once made anybody cool. // I\'m {A.famrole}, so yes, I have strong opinions about who gets the last slice of pizza.'],
    ['B','Stop. I need to see that. Do it at dinner tonight. // Ha! That explains how you eat. You protect your plate.'],
    ['A','Ten bucks says I get a round of applause. // I do protect my plate. I have no shame about it.'],
    ['B','I like this. We should do this more. Just talk about nothing. // Okay, good. I\'m glad we did this.'],
    ['A','Agreed. Less strategy, more normal human stuff. // Same. I needed a break from the game talk.']
  ]);
  S('first-real-chat-b','personal','deep',['Backyard — Hammock','Bedroom','Kitchen'],{lvl:0,fx:{depth:0,warm:1},when:any},[
    ['A','Okay, rapid-fire. I\'m going to ask you ten questions and you can\'t overthink them. // Game: three questions each, no passing. Ready?'],
    ['B','Oh no. Fine. Go. // This feels like a trap. Okay, go.'],
    ['A','Comfort food. // Pet peeve. // First thing you\'re eating when you leave.'],
    ['B','{B.comfort}. Don\'t judge me. // {B.peeve}. I will lose my mind. // Honestly? {B.comfort}.'],
    ['A','That\'s a really good answer. Mine\'s {A.comfort}. // Ha! Oh, that\'s mine too. Mostly. Mine\'s {A.comfort}.'],
    ['B','Pet peeve. Go. // Okay, you. Pet peeve.'],
    ['A','{A.peeve}. I can\'t even sit near it. // {A.peeve}. I know, I\'m dramatic. I don\'t care.'],
    ['B','We\'re going to have a problem in this house, then. // Oh, that\'s a good one. I\'m with you on that.'],
    ['A','Biggest thing you miss from home? // Okay, last one. Who do you miss the most right now?'],
    ['B','My bed. And my phone, but I\'m trying not to say that out loud. // My family. All of them. Even the annoying ones.'],
    ['A','Same. Okay, that was fun. I know you better than I did ten minutes ago. // See, now that I know that, I feel like we\'re actually friends.'],
    ['B','It\'s the little stuff that matters. Do this again tomorrow? // Weird that it took a game of twenty questions for me to like you more.'],
    ['A','Absolutely. I\'ll come up with better questions. // Ha, thanks. I think.']
  ]);
  S('hobbies-chat','personal','deep',['Backyard — Patio','Living Room','Kitchen','Bedroom'],{lvl:0,fx:{depth:0,warm:1},when:any},[
    ['A','What do you do when you\'re not in a house with seventeen people and no phone? // I\'ve been wondering what your normal life looks like.'],
    ['B','Honestly? Not much. I work, I see my friends, I sleep. This is the most social I\'ve ever been. // Ha, normal? I\'m always on the go. Nothing relaxing.'],
    ['A','That sounds peaceful, actually. // Okay, but what do you do for fun?'],
    ['B','When I was a kid I {B.kid}. I guess I never really grew out of it. // I {B.kid} when I was little, so now I just do a grown-up version of that.'],
    ['A','That\'s adorable. I love it. // Wait, that\'s the best answer I\'ve heard in here.'],
    ['B','What about you? What did you do as a kid? // Okay, don\'t make me do all the talking. What\'s yours?'],
    ['A','I {A.kid}. My family thought I was a little weird. // I {A.kid}. I\'m surprised I turned out normal. Am I normal? Don\'t answer that.'],
    ['B','I would have been your friend. Immediately. // Normal is overrated. You\'re fine.'],
    ['A','Okay, that means a lot. I don\'t say this to many people in here. // See, this is why I wanted to sit with you.'],
    ['B','We should do something together out here tomorrow. // Next time, bring the stories. I like them.'],
    ['A','Deal. // Deal. I have a lot of them.']
  ]);
  S('family-talk','personal','deep',['Backyard — Patio','Bedroom','Kitchen','Backyard — Lounge chairs'],{lvl:1,fx:{depth:1,warm:1.2},when:any},[
    ['A','Do you ever think about what your family is doing right now? // I got a little emotional in the diary room today. I was thinking about home.'],
    ['B','All the time. I wonder if they\'re watching. // Same. I try not to think about it, and then I think about nothing else.'],
    ['A','I\'m {A.famrole}, and the quiet in here is the strangest part for me. // I grew up in {A.house}. So the silence in here is weird for me.'],
    ['B','I\'m {B.famrole}. I talk to {B.sib} every single day. I miss that more than anything. // I know that feeling. I\'d give anything to hear {B.sib} complain about something stupid.'],
    ['A','Are you close with everybody? // Do you get along with your family?'],
    ['B','Mostly. We fight, we make up, we pretend nothing happened. That\'s our whole system. // We\'ve had our moments, but they\'re mine. I\'d do anything for them.'],
    ['A','That sounds healthy. My family is more like a group chat that never ends. // That sounds like mine. Loud and complicated.'],
    ['B','What would they say about you if I asked them? // What do they think you\'re doing in here?'],
    ['A','That I\'m too trusting. That I should watch out for people. // They\'d say I\'d cry on the first day and then win. Neither of those has been confirmed.'],
    ['B','Are you? Too trusting? // You haven\'t cried. Yet.'],
    ['A','Sometimes. I\'m trying to figure out who\'s worth it in here. // Give it time. This house has a lot of onions.'],
    ['B','Well, I\'m glad you told me. I think I like you more now. // Ha. Okay. Whatever happens, I\'m glad we\'re talking.']
  ]);
  S('childhood-stories','personal','deep',['Backyard — Hammock','Bedroom','Living Room','Backyard — Pool'],{lvl:1,fx:{depth:1,warm:1.3},when:any},[
    ['A','Tell me something about little you. I\'m curious. // Okay, what were you like as a kid?'],
    ['B','I was a handful. I {B.kid}, and then I\'d act like I didn\'t. // I was shy until I wasn\'t. Then I never stopped talking. I {B.kid}.'],
    ['A','I can absolutely see it. // That tracks. You haven\'t changed.'],
    ['B','What about you? Were you the good kid or the problem? // I need to know. Good kid or troublemaker?'],
    ['A','Honestly, both. I {A.kid}. My mom still tells people that story. // Good kid on the outside. Chaos inside. I {A.kid}.'],
    ['B','That\'s so cute. I need to meet your family after this. // Okay, now I want to see a photo. Is that allowed? Can we ask?'],
    ['A','They would love you. Seriously. My mom collects people like that. // Ha! If we make it out, I\'ll show you everything.'],
    ['B','What\'s the thing you were proudest of back then? // Do you think the kid version of you would be proud of you now?'],
    ['A','I think so. I\'m a little scared the kid version would ask why I\'m lying in a house full of cameras. // I hope so. She\'d definitely think this was the coolest thing ever.'],
    ['B','Mine would be screaming. Like, nonstop. // Mine would be asking where the snacks are.'],
    ['A','This is the nicest conversation I\'ve had in a week. // I don\'t want to go back inside. This is better.']
  ]);
  S('embarrassing-swap','fun','deep',['Kitchen','Backyard — Pool','Bedroom','Living Room'],{lvl:1,fx:{depth:1,warm:1.2},when:any},[
    ['A','Tell me your most embarrassing moment. Right now. No filter. // Okay, I need a story. Embarrassing. The worse the better.'],
    ['B','Oh no. Okay. I once {B.embar}. Every time I think about it, I want to disappear. // I can\'t believe I\'m telling you this. I once {B.embar}.'],
    ['A','Stop. No. You did not. // I\'m dead. I\'m actually dead.'],
    ['B','I did! And the worst part is people still bring it up. // I did. Everybody saw it. Nobody has ever let me forget.'],
    ['A','Okay, okay, that\'s bad. But I can top it. I once {A.embar}. // Fine. You win nothing, because I once {A.embar}.'],
    ['B','Wait, are you kidding me? That\'s so much worse! // Okay, no. You win. You absolutely win.'],
    ['A','I know! I\'ve never told anyone in here. // I know. It\'s a gift and a curse.'],
    ['B','I\'m taking that to the grave. Or to the finale. // That\'s staying in this room. I promise. Unless I need leverage.'],
    ['A','Don\'t you dare use that as leverage. // Ha! You\'re a monster. I love it.'],
    ['B','I\'m kidding. Mostly. This is the most fun I\'ve had in days. // I\'m kidding. You\'re safe.']
  ]);
  S('dreams-future','personal','deep',['Backyard — Hammock','Backyard — Lounge chairs','Bedroom','Backyard — Patio'],{lvl:1,fx:{depth:1,warm:1.2},when:evening},[
    ['A','If you win this, what\'s the first thing you do? // Be honest. What would you actually do with the money?'],
    ['B','Pay off everything I owe, then breathe. After that, I want to {B.dream}. // I\'ve got a whole list. Number one, I want to {B.dream}.'],
    ['A','That\'s a real answer. I like that. // See, I knew you had a plan.'],
    ['B','What about you? What\'s the dream? // Okay, you\'re up. And don\'t say "be happy." Be specific.'],
    ['A','I want to {A.dream}. I\'ve never said that out loud to anyone. // I want to {A.dream}. It sounds small, but it\'s everything to me.'],
    ['B','It doesn\'t sound small at all. It sounds like you. // Okay, I love that. I would help you do it.'],
    ['A','Thank you. It\'s weird how being in here makes you look at your life from outside. // Right? It makes you realize what actually matters.'],
    ['B','Exactly. I used to think I wanted a big flashy life. Now I want someone to come home to. // I think I\'ve been chasing the wrong things for a long time.'],
    ['A','That\'s deep for a Wednesday. // Okay, that\'s a lot for a patio.'],
    ['B','Ha! This house makes philosophers of us all. // Blame the lack of phones.'],
    ['A','If we both get to the end, we should talk about this again. // We\'re going to remember this conversation. I can feel it.']
  ]);
  S('past-relationships','personal','deep',['Bedroom','Backyard — Hammock','Backyard — Hot Tub','Living Room'],{lvl:2,fx:{depth:2,warm:1.4},when:evening},[
    ['A','Can I ask you something personal? You can say no. // Do you mind if I ask about relationships? I\'m just curious.'],
    ['B','Go ahead. I\'ve got nothing to hide. // Sure. I\'m an open book, apparently.'],
    ['A','Are you seeing somebody back home? Or have you been? // What\'s your love life like when you\'re not on TV?'],
    ['B','Honestly, {B.love}. It still follows me. // It\'s a long story. Honestly, {B.love}.'],
    ['A','I\'m sorry. That sounds hard. // Wow. I had no idea.'],
    ['B','It\'s okay. I\'m better now. I just hate that it makes me guarded with people. // I don\'t talk about it. It\'s weird that I\'m telling you.'],
    ['A','I get it. Honestly, {A.love}. // I get that completely. Mine\'s similar. {A.love}.'],
    ['B','Wow. We should be a support group. // I\'m sorry. You deserve better.'],
    ['A','Ha, a support group in the Big Brother house. We\'d be cancelled by Friday. // Thank you. I didn\'t think you\'d understand.'],
    ['B','It does help to say it out loud. // It helps. Just having someone listen.'],
    ['A','I\'m glad I asked. // Anytime. I mean it.'],
    ['B','Thanks for not making it weird. // You\'re a good listener. That\'s rare in here.']
  ]);
  S('insecurities','personal','deep',['Bedroom','Backyard — Patio','Bathroom','Backyard — Hammock'],{lvl:2,fx:{depth:2,warm:1.4},when:any},[
    ['A','Can I admit something dumb? // I need to say something and I don\'t want you to laugh.'],
    ['B','Of course. I won\'t laugh. // Go. I\'m listening.'],
    ['A','I feel like everybody in here is better at this than me. Smarter, more social, more everything. // I keep thinking I\'m the weakest person in this house and they\'re all just being nice about it.'],
    ['B','That\'s not true. You\'ve gotten this far because people like you. // Okay, first of all, no. Second of all, everybody feels like that.'],
    ['A','You don\'t. You always seem so confident. // Do they? Because it doesn\'t feel that way from where I\'m sitting.'],
    ['B','I\'m terrified half the time. I just talk louder when I\'m scared. // I\'m faking most of it. My biggest fear is {B.fear}, and I think about it every night.'],
    ['A','Really? I would never have guessed. // That\'s the opposite of what I thought.'],
    ['B','Everybody\'s got a thing. Mine is {B.fear}. // Yeah. I\'ve never said it out loud. It\'s {B.fear}.'],
    ['A','Mine\'s {A.fear}. That\'s the real reason I\'m so jumpy about this game. // Mine is {A.fear}. I\'ve been carrying it around since I was a kid.'],
    ['B','Thank you for telling me. I feel like I know you a lot better now. // We\'re going to be okay. Both of us. We\'re doing fine.'],
    ['A','Don\'t tell anybody. // I mean it, though. Don\'t repeat that.'],
    ['B','Never. You have my word. // It stays with me.']
  ]);
  S('proud-and-regret','personal','deep',['Backyard — Lounge chairs','Bedroom','Backyard — Hammock'],{lvl:2,fx:{depth:2,warm:1.3},when:evening},[
    ['A','What are you most proud of? Not the game. Your actual life. // Okay, serious question. What\'s the thing you\'re proudest of?'],
    ['B','Probably {B.proud}. It wasn\'t easy. // That\'s easy: {B.proud}.'],
    ['A','That\'s huge. You should be proud. // I love that. That says a lot about who you are.'],
    ['B','Thank you. What about you? // Do you have one? Or is it still a work in progress?'],
    ['A','Mine\'s {A.proud}. It\'s the thing I think about when I get down in here. // Mine\'s {A.proud}. It\'s what keeps me going.'],
    ['B','And what do you regret? // Okay, flip side. Biggest regret.'],
    ['A','Honestly? It\'s {A.regret}. I think about it more than I\'d like. // Mine\'s {A.regret}. I wish I could go back.'],
    ['B','That\'s fair. Mine is {B.regret}. // I get that. For me, it\'s {B.regret}.'],
    ['A','Weird how the two things sit next to each other. // Funny how that works. The proud thing and the regret thing live in the same place.'],
    ['B','I think that\'s just being a person. // It\'s a pretty good sign, actually. It means you care.'],
    ['A','I\'m really glad we\'re friends in here. // This is a good conversation. Thank you.']
  ]);
  S('hard-things','personal','deep',['Bedroom','Backyard — Hammock','Storage Room','Bathroom'],{lvl:3,fx:{depth:3,warm:2},makes:{type:'secret',label:'{A.fear}'},when:late},[
    ['A','Do you have a minute? I don\'t want to be alone with my head tonight. // I need somebody to talk to and I picked you. Is that okay?'],
    ['B','Of course. Sit. What\'s going on? // Always. What\'s wrong?'],
    ['A','I don\'t even know where to start. This game is eating me alive. // Everything feels loud. In the house, in my head. I just wanted a quiet minute with someone I trust.'],
    ['B','Take your time. I\'m not going anywhere. // You don\'t have to explain it. Just say whatever comes out.'],
    ['A','It\'s the thing I\'m always afraid of: {A.fear}. I thought I\'d left it at home, and it followed me in here. // It\'s the same thing I always come back to: {A.fear}. And in a place like this, there\'s nowhere to hide from it.'],
    ['B','I know. And it\'s not a weakness. It means you care what you\'re doing here. // That makes sense. Everybody here is carrying something. You\'re just brave enough to say it.'],
    ['A','I don\'t feel brave. I feel like I\'m about to cry on a bathroom floor. // I just want to go home and hug my family, and then I want to win this thing. Both. At the same time.'],
    ['B','You can cry. I\'ll sit here. I\'ve cried in worse places. // That\'s allowed. You\'re allowed to want both.'],
    ['A','Thank you. You\'re the only person in here who hasn\'t asked what I can do for them. // You have no idea what this means to me. Honestly.'],
    ['B','I\'m not here for the game right now. I\'m here for you. // We\'re friends. That\'s the whole thing. That\'s all it needs to be.'],
    ['A','Okay. I\'m okay. I\'m better. // Okay. Deep breath. I\'m going to wash my face and pretend I\'m a normal person.'],
    ['B','You are a normal person. A very good one. // And I\'ll be out there if you need me. Anytime.'],
    ['A','I\'ll remember this. // I won\'t forget this. Ever.']
  ]);

  /* ===== personal and silly: groups ===== */
  S('embarrassing-circle','fun','crowd',['Backyard — Lounge chairs','Living Room','Backyard — Pool'],{size:[5,9],cluster:true,fx:{who:'all',warm:.6},when:c=>c.minute>=T(14)},[
    ['A','Okay, we\'re doing this. Everybody tells their most embarrassing story. No skipping. // New game. Most embarrassing thing that ever happened to you. Go around the circle.'],
    ['B','I am not going first. Absolutely not. // Whoever suggested this is the worst person in the house.'],
    ['A','Fine, I\'ll go. I once {A.embar}. // Okay, I\'ll start, because I\'m a leader. I once {A.embar}.'],
    ['*','Stop. // No. // That did not happen.'],
    ['B','Okay, that\'s bad, but mine is worse. I once {B.embar}. // That\'s nothing. I once {B.embar}.'],
    ['C','Oh my god. I can\'t breathe. // That\'s a crime. You should be arrested for that.'],
    ['*','I need to lie down. // Somebody get him water. // I\'m crying.'],
    ['C','Okay, my turn, and I\'m not holding back. I once {C.embar}. // You think those are bad? I once {C.embar}.'],
    ['A','I take it back. You win. You all win. // That\'s the winner. Nobody can top that.'],
    ['*','Not me, I have a worse one. // I am not telling mine. // I\'m going to need a minute.'],
    ['D','I once {D.embar}. And I will deny it if it ever airs. // Okay, mine. I once {D.embar}.'],
    ['B','Please. Please let that be on the feeds. // We\'re all bringing this up at the finale.'],
    ['*','I\'m taking that to the grave. // Best night ever. // We are never going to look at each other the same way again.'],
    ['A','This is the most bonded I\'ve felt to this house. Embarrassment unites us. // Seriously, though, this is the nicest thing we\'ve done all week.']
  ]);
  S('truth-confessions','fun','crowd',['Backyard — Lounge chairs','Living Room','Bedroom'],{size:[5,8],fx:{who:'all',warm:.5},when:late},[
    ['A','Okay, it\'s late and nobody\'s listening. Everyone says one true thing they\'ve never told anyone in here. // Late-night confessions. One each. Nothing game-related.'],
    ['B','That\'s a dangerous idea. // I love and fear this.'],
    ['A','I\'ll go. {A.talent}. I\'ve been hiding that for two weeks. // Okay, mine: my comfort food is {A.comfort}, and I\'ve been sneaking it at night.'],
    ['*','Ha! No way. // That\'s not even a confession. // Oh, I knew it.'],
    ['B','I\'ve got a real one. I\'m scared of {B.fear}, and I think about it every night. // Okay. {B.talent}. And {B.peeve} make me crazy, and I\'ve been smiling through it.'],
    ['C','Thank you for telling us. That\'s brave. // Okay, that\'s heavier than I expected for a Tuesday.'],
    ['*','I respect that. // Come here, you. // Honestly, I\'m glad you said that.'],
    ['C','Mine\'s not as deep, but I\'ve been homesick every single day, and I\'ve been hiding it with jokes. // I miss my family so much it hurts. I just don\'t say it.'],
    ['D','Same. I\'m the funny one so no one asks. // We\'re all hiding something in here.'],
    ['*','Okay, I\'m crying. // Group hug? Nobody say no. // This is why I love this house.'],
    ['A','Whatever happens in this game, this part is real. // Remember tonight. Whatever happens.'],
    ['B','Okay, enough. Now somebody say something dumb so I can stop crying. // Now somebody tell a joke before we all fall apart.']
  ]);
  S('future-circle','personal','crowd',['Backyard — Lounge chairs','Backyard — Hot Tub','Living Room'],{size:[4,7],cluster:true,fx:{who:'all',warm:.5},when:c=>c.minute>=T(19)},[
    ['A','Where do you all see yourselves in five years? Not as a Big Brother winner. Your life. // Okay, big question. Five years from now. Where are you?'],
    ['B','Honestly, I want to {B.dream}. That\'s the dream. // I\'d like to {B.dream}. And I\'d like to be proud of how I got there.'],
    ['C','I want to {C.dream}. Everyone laughs, but I\'m serious. // I\'m not sure. But I want to {C.dream}, and this game is helping me figure that out.'],
    ['*','That\'s beautiful. // I love that for you. // I never thought about it like that.'],
    ['A','What about family? Do you see kids, marriage, the whole thing? // And what about the people you\'ll meet here? Think we\'ll stay in each other\'s lives?'],
    ['B','Someday. I want a big noisy house, like the one I grew up in. // I think so. Some of you are going to be in my wedding. I\'m telling you now.'],
    ['C','I want the opposite. Quiet, calm, one dog. // I\'d settle for a quiet Sunday and my family nearby.'],
    ['*','Ha! You\'re getting a dog, I can feel it. // Count me in for the wedding. // I\'ll bring the dog.'],
    ['D','I think about it more than I\'d like. What if I get out and don\'t know who I am anymore? // I\'m just scared I\'ll go back to normal and miss this place.'],
    ['A','That won\'t happen. You\'re going to be fine. // We\'ll keep in touch. We\'ll all be fine.'],
    ['*','That\'s a promise. // I\'m holding all of you to it.'],
    ['B','Okay. Let\'s get through the week first. // And let\'s get through tonight\'s snack run.']
  ]);
  S('superlatives','fun','crowd',['Backyard — Patio','Living Room','Kitchen','Backyard — Pool'],{size:[6,11],fx:{who:'all',warm:.4},when:c=>c.minute>=T(13)},[
    ['A','Okay, superlatives. Who\'s the funniest, who\'s the messiest, who\'s the most likely to cry first. Go. // New game: house awards. Most likely to start a fight, most likely to cry, most likely to win. Go.'],
    ['B','Funniest is obviously {A}. Don\'t argue. // Messiest is {C}. I will not be taking questions.'],
    ['C','I take offense to that. It\'s organized chaos. // That is slander. I\'m a neat person with a lot of stuff.'],
    ['*','The dishes say otherwise. // It\'s true. I saw the sink. // Truth hurts.'],
    ['A','Most likely to cry first? // Most likely to storm out in the middle of a conversation?'],
    ['*','{D}. Definitely. // Me. I know it\'s me. // {B}. And honestly, we love that.'],
    ['D','Okay, that\'s fair. I\'m very in touch with my feelings. // Guilty. I\'m not even going to argue.'],
    ['B','Best liar in the house? // Most likely to be the best player?'],
    ['*','Nobody say it out loud. // Don\'t put that in people\'s heads. // I plead the fifth.'],
    ['A','Okay, that got quiet fast. // Ha, there it is. Nobody wants to say it.'],
    ['C','Because we all know the answer and we\'re all scared of it. // Let\'s keep it fun. I like being friends right now.'],
    ['*','Agreed. Next category. // Okay, best snacks. Go.']
  ]);
  S('movie-night','fun','crowd',['Living Room'],{size:[8,13],fx:{who:'all',warm:.5},when:c=>c.minute>=T(20)&&c.count>=8},[
    ['A','Okay, movie night. We get to pick. Nobody say horror. // Is everybody in? Because if we\'re voting, I want my vote counted.'],
    ['B','I vote comedy. I need to laugh. // Horror. I\'m kidding, please don\'t make me watch horror.'],
    ['*','Comedy. // Comedy, please. // I\'ll watch anything as long as there\'s popcorn.'],
    ['C','Who\'s making the popcorn? // Somebody has to make the popcorn.'],
    ['D','I\'ll do it. Somebody grab blankets. // I\'ll make it, and nobody is allowed to complain about how much butter I use.'],
    ['*','Whoever\'s sitting on my spot, I\'m coming for you. // Scoot over. // Can I get the blanket back, please?'],
    ['A','Okay, everybody settled? No talking during the funny parts. // Shh. It\'s starting.'],
    ['*','Wait, can we rewind? // I missed the first part. // Who\'s talking? Be quiet!'],
    ['B','See? This is why I like these nights. Everybody\'s together and nobody\'s plotting. // For two hours, I forget I\'m in a game.'],
    ['C','Don\'t say that too loud. Somebody will start plotting. // Careful. That\'s when it gets dangerous.'],
    ['*','Ha! Shh. // Okay, okay. Back to the movie.']
  ]);
  S('game-night','fun','crowd',['Living Room','Backyard — Patio'],{size:[6,10],fx:{who:'all',warm:.5},when:c=>c.minute>=T(14)},[
    ['A','Okay, teams. We\'re playing charades and it\'s going to be intense. // Game night! Teams, quickly, before somebody wanders off.'],
    ['B','I\'m not on a team with {C}. We lost last time and I haven\'t forgiven it. // I call {A}. We\'re unstoppable.'],
    ['C','That was one time! And the clue was impossible. // I\'m a great teammate. I just don\'t know how to act out a sandwich.'],
    ['*','Nobody can act out a sandwich. // Ha! I forgot that. // Okay, pick teams.'],
    ['A','First one: movie, three words. // Okay, ready? Go.'],
    ['B','Is it a person? A place? A thing? // Oh my god, is it a shark?'],
    ['*','Yes! Keep going! // Wrong! Think smaller. // I have no idea what he\'s doing.'],
    ['C','Time\'s up! It was "Finding Nemo." You\'re all terrible. // It was a movie about a fish! A fish!'],
    ['D','You were basically doing a dance! // That was the worst thing I\'ve ever seen. Do it again.'],
    ['*','I\'m crying. // This is the best thing that\'s happened all week. // Next round. Now.'],
    ['A','Okay, losers do the dishes. // Winners get to choose the music.']
  ]);
  S('birthday','fun','crowd',['Living Room','Kitchen','Backyard — Patio'],{size:[6,12],anchor:'bday',needBday:true,fx:{who:'all',warm:.8},when:c=>c.minute>=T(16)&&['Saturday','Sunday','Monday','Tuesday','Wednesday'].includes(c.day)},[
    ['B','Okay, everyone, get in here. Somebody go get {A} and keep them distracted. // Shh. Everybody, quiet. {A} is on the way.'],
    ['C','I made a cake. It\'s mostly frosting and hope. // Is the cake supposed to look like that?'],
    ['*','It looks great! // It looks like it lost a fight. // Where are the candles?'],
    ['A','What is going on? Oh my god. Wait, is that for me? // Wait, you guys didn\'t. Oh my god.'],
    ['*','Happy birthday! // Surprise! // Happy birthday, {A}!'],
    ['A','I can\'t believe you remembered. I forgot, honestly. // I\'m going to cry. I\'m actually going to cry.'],
    ['B','Make a wish! But if you say it out loud, it won\'t come true. // Blow out the candles before the frosting melts.'],
    ['A','I wish for nobody to put me on the block this week. // Okay, I\'m wishing. Nobody listen.'],
    ['*','Ha! Smart. // That\'s a good wish. // Cheers!'],
    ['C','Okay, group hug. And if we win a competition, we\'re all going out for pizza. // We\'ve got a card. Everybody signed it.'],
    ['A','This is the best birthday I\'ve ever had in a place with no phone. // This means so much. Seriously. Thank you all.'],
    ['*','Cheers to {A}! // Speech! Speech! // Eat the cake before it collapses.']
  ]);
  S('big-dinner','social','crowd',['Kitchen','Backyard — Patio','Living Room'],{size:[7,13],fx:{who:'all',warm:.5},when:c=>c.minute>=T(17)&&c.minute<T(21,30)},[
    ['A','Okay, who\'s cooking tonight? We have rice, chicken, and whatever\'s in that bag. // Dinner. Who has an idea? Because if it\'s sandwiches again, I\'m leaving.'],
    ['B','I\'ll do the chicken. If somebody else does the rice, I might actually get through this. // I\'ll cook. But I need two helpers and nobody who hovers.'],
    ['C','I\'ll do rice. Don\'t let me burn it. // I\'m on vegetables. Where is the good knife?'],
    ['*','Somebody hid the good knife. // I\'ll set the table. // Who\'s on dishes? Because I did them yesterday.'],
    ['D','We\'ll do rock-paper-scissors for dishes. Loser washes. // Dishes are the real competition in this house.'],
    ['*','Rock, paper, scissors! // Best of three! // I hate all of you.'],
    ['B','Okay, taste this. Is it too salty? // Honest feedback. Don\'t just say it\'s good.'],
    ['C','Needs something. More garlic? // It\'s perfect. Seriously. Don\'t touch it.'],
    ['*','Smells amazing. // Is it ready yet? // I\'m starving. I could eat the table.'],
    ['A','Okay, everybody sit. And let\'s not talk about the game for ten minutes. // Please can we just have one dinner where nobody mentions a nomination?'],
    ['*','Deal. // Ten minutes. Starting now. // I\'ll try. No promises.'],
    ['D','Fine. Where\'s everybody\'s favorite place to eat back home? // Okay, best meal of your life. Go.']
  ]);
  S('pool-party','fun','crowd',['Backyard — Pool'],{size:[7,12],fx:{who:'all',warm:.5},when:c=>c.minute>=T(12)&&c.minute<T(19)},[
    ['A','Cannonball contest! Everybody gets one jump and I decide the winner. // Okay, loser of the dive contest does a dare. Who\'s in?'],
    ['B','You decide? Absolutely not. We need a neutral judge. // Why are you the judge? I have been training for this.'],
    ['C','I\'ll judge. I\'m impartial. I\'m not even getting in. // I vote that I\'m the judge, and nobody argues.'],
    ['*','Nobody believes you. // Ha! Rigged. // Okay, who\'s going first?'],
    ['D','I\'ll go. Watch this. // Okay, watch closely. This is going to be incredible.'],
    ['*','That was a belly flop. // Ten out of ten. // I felt that from here.'],
    ['B','I\'m next. Prepare to be amazed. // Okay, this is my move. I call it The Dolphin.'],
    ['*','It looked nothing like a dolphin! // That was better than I expected. // Next!'],
    ['A','Okay, results. The winner is... everyone who didn\'t land on their back. // Okay, I\'ve made my decision. Dare time for the loser.'],
    ['C','Dare: loser has to sing the national anthem, loudly, in the kitchen. // Dare: loser makes dinner for everybody tomorrow.'],
    ['*','Do it! Do it! // I\'m filming this in my head. // This is going to be amazing.']
  ]);
  S('group-dance','fun','crowd',['Living Room','Backyard — Patio'],{size:[6,12],fx:{who:'all',warm:.5},when:c=>c.minute>=T(21)},[
    ['A','Okay, nobody\'s doing anything. We\'re having a dance party. Right now. // Music! Somebody put on something I can move to.'],
    ['B','I don\'t dance. // I can\'t believe I\'m about to embarrass myself in front of seventeen people.'],
    ['*','Everybody dances in here. // Come on! // Oh, you\'re dancing.'],
    ['C','Somebody do the thing from the competition. // Okay, I\'ve got a routine. Watch.'],
    ['*','Oh no. // Somebody get a camera. // This is incredible.'],
    ['D','I\'m doing the worm. // I\'m not good at this, but I\'m committed.'],
    ['*','That\'s not the worm. // Ten out of ten. // Somebody check on him.'],
    ['A','This is the best thing that\'s happened all day. I forgot about nominations for a second. // For ten minutes I didn\'t think about the game. It was perfect.'],
    ['B','Don\'t jinx it. // Don\'t say that out loud. You\'ll summon it.'],
    ['*','Next song! // Play something slow. I need a break. // I\'m so tired but I don\'t want to stop.']
  ]);
  S('storm-night','social','crowd',['Living Room','Backyard — Patio'],{size:[8,13],fx:{who:'all',warm:.6},when:c=>c.minute>=T(19)&&c.count>=9&&c.week>=2},[
    ['A','Is everybody seeing this? The whole sky is lit up. // Did anybody hear that? That was thunder.'],
    ['B','They\'re going to make us go inside. // I love it. I want to stay out here.'],
    ['*','Is it safe out here? // Production will tell us. // I\'m not going anywhere until somebody makes me.'],
    ['C','Everybody get inside before the rain starts. Grab the cushions! // Come on, move! Bring the blankets!'],
    ['*','The cushions are soaked! // Grab the food! // Somebody get the speaker!'],
    ['D','This is the first thing that\'s felt like a team all week. // We\'re actually working together. Look at us.'],
    ['*','Don\'t get used to it. // Ha! We should do this every day. // I\'m soaked.'],
    ['A','Okay, everybody\'s in. Everyone okay? // Okay, headcount. Is everybody here?'],
    ['*','Here! // Present! // I\'m here and I\'m freezing.'],
    ['B','Weirdly, I feel closer to everybody right now. // Funny how a little chaos makes us nicer.']
  ]);
  S('workout-group','fun','crowd',['Gym','Backyard — Patio'],{size:[4,8],cluster:true,fx:{who:'all',warm:.4},when:c=>c.minute<T(15)},[
    ['A','Okay, who\'s doing the workout with me? And no, stretching doesn\'t count. // Workout time. Who wants to suffer with me?'],
    ['B','I\'ll do a little. Not a lot. // Fine. But if I throw up, I\'m blaming you.'],
    ['*','I\'m in. // I\'m going to regret this. // Somebody turn the music up.'],
    ['C','Okay, one-minute plank. Everybody. // Let\'s do pushups. Ten each. Don\'t cheat.'],
    ['*','I\'m dying. // That\'s not ten. That\'s three. // I\'m not cheating, my arms are just short.'],
    ['B','I can\'t feel my arms. // Is this working? It feels like it isn\'t working.'],
    ['A','It\'s working. Trust me. Nobody\'s gonna say they didn\'t feel it tomorrow. // Another round. Come on, we\'re almost done.'],
    ['*','You\'re a monster. // I\'ll do one more. One. // Ha! Come on, everybody.'],
    ['C','This is actually fun. I didn\'t expect to like this. // I\'m going to be sore for a week.'],
    ['A','Same time tomorrow? // See? Teamwork.']
  ]);

  /* ===== deep game talk: reasoning, doubts, pushback, consequences ===== */
  const hasHoh=c=>!!c.hoh;
  S('target-debate','strategy','crowd',['Bedroom','Backyard — Patio','Bathroom','Storage Room'],{size:[3,4],cluster:true,x:'threat',y:true,fx:{who:'AB',warm:.4},makes:{type:'plan',label:'putting {X} up',x:'X'},when:c=>c.count>=7},[
    ['A','Okay, I want to say something and I want your honest pushback. I think {X} is the biggest threat in this house. // Can we talk about {X}? I keep going back and forth and I need other brains on it.'],
    ['B','Why {X}? What\'s your reasoning? // Walk me through it. Is it comps, or is it people?'],
    ['A','Both. {X} wins when it matters and everybody likes {X}. At the end, that\'s a jury vote you can\'t beat. // Because every time something important comes up, {X} is in the middle of it. Somebody has to say it out loud.'],
    ['C','I don\'t disagree, but who\'s going to back the move? You can\'t take a shot at {X} unless the votes are there. // I think that\'s true. But what if it goes wrong? Then {X} is gunning for us all.'],
    ['A','That\'s the part I can\'t answer yet. If we move, we need at least three people who would never tell {X}. // That\'s why I wanted to talk now, not the night before the ceremony.'],
    ['B','Honestly, I trust you. I don\'t trust half the people who\'d be in that vote. // I\'m in if it\'s the right moment. But if it\'s early, {X} walks away and we look desperate.'],
    ['C','What about {Y}? If {Y} is the real danger, we\'re wasting the week. // Everybody says {X}, but I\'d put {Y} ahead of {X} if I were being strategic.'],
    ['A','{Y} is dangerous too. But {Y} plays quiet. {X} plays loud. Loud is easier to target and harder to beat. // {Y} is a backup. If {X} gets out of reach, that\'s the plan B.'],
    ['B','Okay, so we\'re looking at {X} first, {Y} second. What does that do to our own games? // And what do we tell people? Because if I lie to everybody, I\'m going to mess up.'],
    ['A','It means we\'re not the obvious target after that. Whoever\'s left is the new villain. // We say nothing yet. Keep it between us until one of us has the power.'],
    ['C','And if someone pulls us in a different direction? What if one of us flips? // I\'m worried this is going to leak. I have a feeling one of us has a big mouth.'],
    ['B','Then we find out who it was and we don\'t trust them again. That\'s the deal. // It won\'t leak. If it does, we\'ll know exactly who it was.'],
    ['A','Good. Nobody tells anyone. Not your best friend. // Then we stay quiet and watch. If the chance comes up, we\'re ready.'],
    ['C','Fine. I\'m in. But I want it said that I think this is risky. // Fine. But if it blows up in my face, I\'m blaming you.'],
    ['B','Noted. We\'re agreed. Let\'s go before somebody sees us. // Okay. Scatter. Act normal.']
  ]);
  S('loyalty-or-move','strategy','alliance',['Bedroom','Bathroom','Storage Room','Backyard — Patio'],{size:[3,5],x:'disliked',fx:{who:'AB',warm:.2},makes:{type:'suspicion',label:'whether {X} is really with the group',x:'X'},when:c=>c.count>=6},[
    ['A','Can I say something that\'s going to make everybody uncomfortable? // Be honest with me, all of you. Do we trust {X}?'],
    ['B','Depends what you mean. Do I like {X}? Yes. Do I trust {X}? I\'d say it\'s fifty-fifty. // Where is this coming from?'],
    ['A','I keep seeing {X} whispering with people outside of this group. And when I ask, I get a really smooth answer. // I don\'t know. I\'ve got a feeling. And I\'ve been right before.'],
    ['C','That doesn\'t mean {X} is lying. Everybody talks to everybody. // You\'re describing normal behavior. We\'re all doing it.'],
    ['A','Sure. But I\'m asking if we\'re willing to bet our games on it. // I know. And I hate that I\'m asking. But if we get this wrong, it\'s us on the block.'],
    ['B','What\'s the move, then? Do we cut {X} loose? Or keep {X} close and feed bad information? // I\'m not ready to turn on someone yet. I\'d rather test it first.'],
    ['C','Testing it is smart. Tell {X} something small and see if it travels. // And if it does? Then we know. If it doesn\'t, we owe {X} an apology we never say out loud.'],
    ['A','Okay. Small lie, see where it goes. Everybody keeps their mouth shut. // That works. But if {X} hears about this meeting, it\'s over.'],
    ['B','I don\'t like lying to people I\'m loyal to. But I like getting blindsided even less. // Fine. But I want it on record that I hope I\'m wrong about {X}.'],
    ['C','Same. If {X} is clean, this just makes the group stronger. // If {X} is not, we\'ll find out. Quickly.'],
    ['A','Thank you. That\'s all I needed. We stay loyal to each other first. // Good. Nobody says a word.']
  ]);
  S('final-two-talk','strategy','close',['Backyard — Hammock','Bedroom','Storage Room','Bathroom'],{fx:{warm:.8},when:c=>c.count<=12&&c.count>=4},[
    ['A','Can we have the final two conversation? The real one, not the one we have in front of everybody. // I want to ask you something and I need you to be honest. If it comes down to it, do you take me?'],
    ['B','That\'s a loaded question. // Of course I do. Why would you even ask?'],
    ['A','Because I\'ve watched people say that and then change their minds the second it\'s real. // Because I need to know. People lie in this house about this exact thing.'],
    ['B','Okay. Honest answer: yes, I want to sit next to you. But I\'m not going to pretend I don\'t think about how the jury would see it. // Yes. But only if you\'d take me. I\'m not dragging someone to the end who\'d cut me.'],
    ['A','That\'s fair. I\'d take you. But I\'m scared that you\'re a better player than me. // I would. And that scares me, because you\'re better with the jury than I am.'],
    ['B','Then we have to make each other look good. We help each other win things and we don\'t throw each other under. // That\'s what makes it work. Neither of us can be a goat.'],
    ['A','What if someone puts us against each other? Like a final-three vote? // What happens if one of us has to put the other one up?'],
    ['B','Then we talk first. Always. No surprises. // Then it\'s not personal. We tell each other it\'s coming and we mean it.'],
    ['A','I like that. It\'s weird how much I want this to be real. // Okay. Deal. I\'m going to hold you to it.'],
    ['B','Same. And if I ever slip up, call me out. // You can. And I\'ll call you out too.'],
    ['A','Alright. That stays between us. // Okay. Let\'s go back out there and be normal.']
  ]);
  S('who-is-loyal','strategy','crowd',['Bedroom','Backyard — Patio','Kitchen','Bathroom'],{size:[3,5],cluster:true,x:'threat',y:true,fx:{who:'AB',warm:.3},when:c=>c.count>=6},[
    ['A','Okay, I\'m going to ask who we think is actually loyal in this house. Not who says they are. // Let\'s rank them. Who\'s genuinely loyal and who\'s just pretending?'],
    ['B','That\'s easy. Nobody. // That list is going to be really short.'],
    ['C','I\'d put {X} in the genuine column. {X} has been straight with me from day one. // I\'m not so sure about {X}. {X} agrees with everyone. That\'s not loyalty. That\'s survival.'],
    ['A','Survival is a strategy. I don\'t blame {X}. But it means {X} can flip the second the wind changes. // That\'s the point. People who agree with everybody are the ones you can\'t count on.'],
    ['B','And {Y}? // What about {Y}? Do we believe {Y}?'],
    ['C','{Y} scares me because {Y} never says anything that can be repeated. Pure poker face. // I believe {Y} when it\'s convenient for {Y}. That\'s the problem.'],
    ['A','So who do we trust? Honestly. // So the safest answer is nobody. But we have to trust somebody.'],
    ['B','The people in this room. Right now. // I trust you two. That\'s it. That\'s the list.'],
    ['C','That\'s a short list. But it\'s a good one. // Okay. We watch the others. Quietly.'],
    ['A','Agreed. And if anyone gets caught lying, we all know about it. // Let\'s make a rule: any lie gets reported to this group first.']
  ]);
  S('jury-talk-long','strategy','crowd',['Bedroom','Backyard — Patio','Kitchen','Storage Room'],{size:[3,5],cluster:true,fx:{who:'AB',warm:.2},when:c=>c.count<=12&&c.count>=5},[
    ['A','We need to think about the jury. Every person we send out is a vote at the end. // Honestly, the jury is the whole game now. Think about who\'s sitting over there.'],
    ['B','I haven\'t thought about it that much. Who\'s going to be bitter? // True, but nobody can predict the jury. It\'s a house of emotions.'],
    ['A','The people who got blindsided. They\'re going to remember every lie. // The people we\'ve been rude to. That\'s who we have to be careful about.'],
    ['C','I\'d rather be honest and lose a vote than lie and be hated. // Be real: if you\'re the one who took the shot, you have to own it. That\'s what wins votes.'],
    ['B','That\'s easy to say when you\'re not the one making the move. // And what if the move is the only way to survive? That\'s still a respectable vote.'],
    ['A','It is. But the jury wants to hear why. If you can\'t explain it, you\'re dead. // That\'s the point. You need a story. Not an excuse. A story.'],
    ['C','Then we all need to be able to say, "I did that because of this." And mean it. // So everybody needs to leave people on good terms. Even if it\'s awkward.'],
    ['B','Okay, I can do that. I just don\'t love the idea of being nice to people I\'m about to evict. // I\'m learning that. It\'s harder than it looks.'],
    ['A','It\'s the real game, honestly. Not the comps. How you treat people on their way out. // I mean, nobody forgets how you treated them in their last week.'],
    ['C','Remember this conversation next Thursday. // Let\'s keep that in mind. All of us.']
  ]);
  S('comp-recap-hoh','strategy','crowd',['Kitchen','Backyard — Patio','Living Room'],{size:[4,7],hohNotInScene:true,when:c=>hasHoh(c)&&!!c.W.hohComp&&c.day!=='Thursday-pre-eviction',fx:{who:'all',warm:.2}},[
    ['A','I still can\'t believe how close that was. I was right there at the end of that {hohcomp} comp. // Okay, can we talk about the {hohcomp} comp? Because I\'m still mad about how it ended.'],
    ['B','You were not close. You dropped on the second round. // I thought you had it. Then you went down on the last stretch.'],
    ['A','I did not drop. My hand slipped! That\'s different. // It was my wrist. I had it. I swear, one more second.'],
    ['C','Honestly, {hoh} deserved it. {hoh} paced it perfectly. Everybody else burned out. // I\'m not surprised. {hoh} is a comp beast and nobody wants to say it.'],
    ['*','That\'s fair. // I thought {hoh} would crack. // I was the first one out. I\'m not proud.'],
    ['B','The scary part is that {hoh} has been in every important competition. That\'s a threat. // I keep wondering how many of those {hoh} can win before somebody does something about it.'],
    ['A','Right now, we have to figure out who\'s going to be safe. And who isn\'t. // Which is why we need to be nice to {hoh} this week.'],
    ['C','Or at least not rude. // Smile, say good game, and stay out of the line of fire.'],
    ['*','Easy. Great. // I\'ll bring cookies. // I already told {hoh} congratulations.'],
    ['B','Do you think {hoh} is going to go after anyone from this group? // Okay, but seriously: who\'s in trouble?'],
    ['A','I don\'t know. That\'s what keeps me up at night. // Hopefully nobody. But hope isn\'t a plan.']
  ]);
  S('comp-recap-pov','strategy','crowd',['Kitchen','Backyard — Patio','Living Room'],{size:[4,7],povNotInScene:true,when:c=>c.povDone&&!!c.W.povComp&&!c.vetoDone,fx:{who:'all',warm:.2}},[
    ['A','I can\'t stop replaying the {povcomp} comp. I was so close. // Okay, can we talk about the {povcomp} comp? Because that was nuts.'],
    ['B','You were nowhere close. {pov} was ahead the whole time. // I\'ll never forget how {pov} looked at the end. Pure relief.'],
    ['A','I had a bad start. If I\'d started better, I would\'ve beaten {pov}. // I was cramping. I\'m not making excuses.'],
    ['C','You say that every time. Honestly, {pov} earned it. // That\'s the thing about {pov}. When it matters, {pov} shows up.'],
    ['*','Respect. // That was a clean win. // Honestly, I was rooting for {pov}.'],
    ['B','Now we have to see what {pov} does with it. That\'s the whole week. // It changes everything. If {pov} uses it, who goes up? If not, who\'s safe?'],
    ['A','Everybody\'s lobbying already. I\'ve seen at least three people go up to {pov}. // I\'m not even going to talk to {pov} yet. I\'m going to let it simmer.'],
    ['C','Smart. Too much pressure and {pov} will dig in. // That\'s a good plan. Sometimes the best move is to say nothing.'],
    ['*','Yeah, give it time. // I\'m just glad it\'s not me on the block. // I\'m staying out of it.'],
    ['B','Ha! You say that now. // Famous last words.']
  ]);
  S('info-trade','strategy','neutral',['Bedroom','Backyard — Patio','Bathroom','Storage Room'],{x:'disliked',fx:{warm:.5},makes:{type:'rumor',a:'A',b:'B',label:'what {X} has been telling each of them',x:'X'},when:c=>c.week>=2},[
    ['A','I think we should compare notes. I\'ve been hearing stuff and I want to know if it matches. // Can we just be honest with each other for five minutes? I\'ll go first.'],
    ['B','Okay. I\'m listening. // Go. I\'ve been waiting for someone to say this.'],
    ['A','{X} told me you were thinking of putting me up. // I heard from {X} that you don\'t trust me.'],
    ['B','What? That\'s not true. {X} told me the same thing about you! // That\'s not even close. {X} told me you were talking behind my back.'],
    ['A','Wait. That\'s exactly what {X} told me. // Hold on. Did {X} say it in the same words? Like exactly?'],
    ['B','Almost word for word. // Honestly, yes. It was too clean.'],
    ['A','So {X} is playing us against each other. // So {X} has been telling us both different stories.'],
    ['B','Why would {X} do that? What does {X} get? // That doesn\'t make sense. Unless {X} is trying to split us.'],
    ['A','If we\'re divided, nobody\'s watching what {X} is doing. // Because a divided house can\'t catch the real threat.'],
    ['B','Okay, so we don\'t say anything to {X}. We watch. We find out who else got the same story. // We keep this between us. Nobody knows we compared notes.'],
    ['A','I like that. I\'m glad we talked. // That\'s the smartest thing we\'ve done all week.'],
    ['B','Me too. Honestly, I feel better about you now. // Same. And I\'m going to be a lot more careful with {X}.']
  ]);
  S('manipulation-pitch','strategy','any',['Bedroom','Backyard — Patio','Kitchen','Backyard — Hammock'],{fx:{warm:.3},makes:{type:'suspicion',a:'B',b:'A',label:'the way {A} has been talking to people'},when:c=>c.week>=2&&c.count>=6},[
    ['A','Can I tell you something? I\'ve been thinking about you a lot this week. // I\'m going to be real with you. You\'re one of the only people I trust in here.'],
    ['B','Okay. That\'s nice. What\'s the catch? // Aw. Thank you. What\'s up?'],
    ['A','No catch. I just don\'t want you to get blindsided, and I\'ve been hearing things. // I just think you deserve the truth. Some people aren\'t as loyal to you as you think.'],
    ['B','Who? Names. // Like who? I need specifics.'],
    ['A','I don\'t want to cause drama. I\'m just saying, watch your back. // I can\'t say. But if I were you, I\'d stay close to me.'],
    ['B','That\'s vague. // That doesn\'t help me.'],
    ['A','I know. I\'m trying not to be messy. If you need me, I\'m here. We\'re on the same side. // I know it\'s vague. I trust you to figure it out. We\'re a good team.'],
    ['B','I appreciate that. I\'ll keep my eyes open. // Okay. Thank you. I\'ll think about it.'],
    ['A','Think about it, but don\'t take too long. // Good. Remember who told you first.'],
    ['B','Noted. // I will.']
  ]);
  S('suspicion-vent','strategy','thread',['Bedroom','Bathroom','Backyard — Patio'],{threadType:'suspicion',third:true,fx:{warm:.4,tense:.3,who:'AB'},escalates:true,when:any},[
    ['A','Can I vent? I keep thinking about {rc}. // I need to say something and you can\'t repeat it.'],
    ['C','Of course. What\'s going on? // Sure. What happened?'],
    ['A','I don\'t trust {B}. Not after {rc}. It felt off. // Something about {rc} still bothers me.'],
    ['C','Off how? // What did {B} do, exactly?'],
    ['A','It\'s not one thing. It\'s the pattern. Every time I think I\'m safe, {B} says something that makes me wonder. // It\'s the way {B} looks at me when I say something. Like {B} is deciding if I\'m useful.'],
    ['C','That might just be {B}. Some people look like that. // I\'ve noticed it too, actually.'],
    ['A','If I\'m wrong, I\'m being paranoid. If I\'m right and I ignore it, I\'m next. // I can\'t afford to be wrong in either direction.'],
    ['C','Then keep your distance but stay friendly. Don\'t give {B} a reason to act. // Watch. Don\'t say anything. If something happens, you\'ll know.'],
    ['A','That\'s what I needed to hear. Thanks. // Okay. I can do that. I just needed someone to say it.']
  ]);
  S('plan-checkin','strategy','thread',['Bedroom','Backyard — Patio','Bathroom','Storage Room'],{threadType:'plan',fx:{warm:.4},resolves:true,when:c=>c.count>=6},[
    ['A','Hey, are we still thinking about {rc}? // I\'ve been thinking about our conversation. The {rc} thing.'],
    ['B','I\'ve been wondering the same thing. I kept going back and forth. // I haven\'t stopped thinking about it. Where\'s your head at?'],
    ['A','Honestly, I\'m not sure it\'s the right time anymore. Somebody saw us talking. // I\'ve changed my mind a little. The risk feels bigger than it did.'],
    ['B','Wait, really? I thought you were all in. // Hold on. That surprises me. What changed?'],
    ['A','I talked to {X} today, and it made me wonder if we\'re missing something. // I\'ve just been watching how everybody\'s acting, and the room feels different.'],
    ['B','Okay, but if we back off, we\'re leaving a real threat in the game. // I get it, but I don\'t want to look back and wish we had done it.'],
    ['A','I know. But the timing is everything. If we wait a week, we\'ll have better numbers. // We can still do it. Just not right now.'],
    ['B','That\'s fair. I\'m okay with waiting if we both agree. // Okay. We wait. But we don\'t forget.'],
    ['A','Never. We keep eyes on it. // Deal. And we talk before anything changes.']
  ]);
  S('strategic-mistake','strategy','close',['Bedroom','Bathroom','Backyard — Patio','Storage Room'],{x:'disliked',fx:{warm:.5},when:c=>c.week>=2},[
    ['A','I messed up. Really messed up. // I need your help. I think I said something I shouldn\'t have.'],
    ['B','What did you do? // Okay, breathe. What happened?'],
    ['A','I told {X} about our plan. I thought I could trust {X}. // I let something slip to {X}. I wasn\'t thinking. I was just talking.'],
    ['B','Why would you tell {X}? Of all people? // You told {X}? Okay. Okay. What exactly did you say?'],
    ['A','I didn\'t say everything. Just enough that {X} would know. // I said it in a way that sounded harmless. But I know how {X} works.'],
    ['B','Then we have to move before {X} does. // That\'s bad. But it\'s not game over. Let\'s fix it.'],
    ['A','How? // Do you have a plan?'],
    ['B','We tell {X} something different. Make it look like the plan changed. // We act like it was a joke. And we change the target.'],
    ['A','You\'d do that for me? // That could work.'],
    ['B','That\'s what friends are for. Just don\'t do it again. // Of course. But next time, come to me first.'],
    ['A','I swear. I\'ll never forget this. // Thank you. Seriously.']
  ]);
  S('numbers-count','strategy','crowd',['Bedroom','Backyard — Patio','Bathroom','Storage Room'],{size:[4,6],cluster:true,hohNotInScene:true,noNoms:true,when:c=>c.hasNoms&&c.noms.length>=2&&c.hasEviction&&c.count>=7,fx:{who:'AB',warm:.2}},[
    ['A','Okay, let\'s do the math. {n1} and {n2} are on the block. Who\'s going? // We need to count. Who do we think the house is voting for?'],
    ['B','Depends who\'s lobbying hardest. {n1} has been working the room all day. // I think it\'s too close to call. {n2} has a lot of friends.'],
    ['C','What do you mean by too close? We have a handful of votes locked. // I\'ve counted. It\'s tight.'],
    ['A','Who is actually locked? Not who says it, who\'s actually locked. // Careful. Half of these people are saying yes to both.'],
    ['B','Us, for sure. Three. Maybe four if {X} stays on our side. // I\'d say we\'re at three. Maybe four.'],
    ['C','And the rest? // Who are the question marks?'],
    ['A','The quiet ones. The ones who say "I\'m good with whatever." Those are the votes that flip. // The ones who haven\'t said a word are the ones I worry about.'],
    ['B','Okay. Then we talk to the quiet ones. One by one. Not together. // I\'ll take the quiet ones. You two focus on the loud ones.'],
    ['C','And if it\'s tied? // What if we come up one short?'],
    ['A','Then it\'s up to {hoh}. And we can\'t control that. // Then we pray. And we have a very awkward week.'],
    ['B','Okay. Divide and conquer. Be careful. // Let\'s move. Before the loud ones get to them.']
  ]);
  S('backup-plan','strategy','crowd',['HOH Room'],{size:[3,5],anchor:'hoh',noNoms:true,x:'disliked',fx:{who:'AB',warm:.4},when:c=>c.hoh&&c.hasNoms&&!c.vetoDone&&c.noms.length>=2&&c.count>=6},[
    ['A','Okay, I want everybody\'s honest opinion. {n1} and {n2} are on the block. But what if the Veto gets used? // Shut the door. We need a backup plan, in case someone takes someone down.'],
    ['B','Who are you thinking? You can\'t put someone up who\'s going to hold it against you. // Do you already have a name?'],
    ['A','{X} is my first choice. {X} is the least likely to come after us. // Honestly, I\'m between {X} and someone else. I don\'t know yet.'],
    ['C','What about the person who\'d be angriest? Because that person could be a problem. // Be careful. If you put the wrong person up, you start a war.'],
    ['A','Right. That\'s why I\'m asking. Who\'s the safest replacement? // Okay, so who would not take it personally?'],
    ['B','Honestly? I think {X} would. It\'s not a close friend. // Someone who isn\'t close to you. That\'s the whole point.'],
    ['C','But can we count on {X}\'s vote? If the target flips, that changes everything. // That doesn\'t matter if the target is right. Just don\'t put up a friend.'],
    ['A','Okay, so {X} is the plan, if it comes to that. // That\'s settled, then. {X} goes up only if I have to.'],
    ['B','And if the Veto isn\'t used, none of this matters. // Don\'t tell anyone. If it leaks, the plan\'s dead.'],
    ['C','Vault. // Of course. This stays here.']
  ]);
  S('campaign-group','strategy','crowd',['Living Room','Backyard — Patio','Kitchen'],{size:[4,6],anchor:'nom',hohNotInScene:true,fx:{who:'AB',warm:.2},when:c=>c.hasNoms&&c.hasEviction&&c.noms.length>=2&&c.count>=7},[
    ['A','Hey, can I have a minute with all of you? Just so everybody hears it from me. // I know everybody\'s tired of campaigning. But I need five minutes, then I\'ll leave you alone.'],
    ['B','Sure. Go ahead. // Okay. We\'re listening.'],
    ['A','I\'m not going to beg. I want to tell you what I\'ve done for this house and why I should stay. // Here\'s the honest truth: I\'m not a threat. I\'m the person who helps everybody here, and I want to keep doing that.'],
    ['C','What would you do if you stayed? Who would you go after? // You say that. But what if you win HOH next week?'],
    ['A','I\'d tell you first. That\'s a promise. I don\'t sneak around. // I\'d go after whoever\'s been lying to me. And no, that\'s not you.'],
    ['B','That\'s a safe answer. What about the votes? Are you counting on us? // Do you have the numbers?'],
    ['A','I\'m not going to pretend. I need your votes. But I\'m not going to lie to get them. // I think I\'m close. But close doesn\'t count.'],
    ['D','Honestly, I haven\'t decided. You\'re not my first choice, but you\'re not my last. // I\'ll think about it. Don\'t read anything into that.'],
    ['*','Same. // I\'ll talk to {hoh}. // I\'ll let you know.'],
    ['A','That\'s all I ask. Thank you for listening. // Fair enough. Just think about it.'],
    ['C','Good luck. We\'ll see. // For what it\'s worth, I appreciate how you handled that.']
  ]);
  S('bloc-meeting','alliance','alliance',['Bedroom','Backyard — Patio','Storage Room','Bathroom'],{size:[4,7],hohNotInScene:true,noNoms:true,fx:{who:'all',warm:.3},when:c=>c.hasNoms&&c.hasEviction&&c.noms.length>=2&&c.count>=8},[
    ['A','Everybody in? Close the door. We\'ve got to settle the vote this week. // Okay. {n1} or {n2}. Decision time.'],
    ['B','I thought we were going {n2}. Did something change? // Do we have to decide tonight? I thought we had until Wednesday.'],
    ['A','It might. I heard something this morning that makes me want to double check everybody. // It\'s better to know now. Then nobody can say they weren\'t told.'],
    ['C','Heard what? // From who? Because everybody\'s saying something different.'],
    ['A','That a couple of people outside this room are working to flip the vote. // That someone is campaigning really hard, and it\'s working.'],
    ['D','That\'s not good. // Okay, that\'s a problem. Do we know who?'],
    ['A','Not yet. That\'s the whole point of tonight. If you\'re wavering, say it now. // Not for sure. But if anyone has a doubt, I need to hear it before the vote.'],
    ['B','I\'m not wavering. But I do feel bad about {n2}. // I\'m solid. I just want to make sure everyone else is.'],
    ['*','I\'m good. // I\'m with the group. // Same.'],
    ['C','Okay, then we\'re all in. If any of you flips, I\'ll know, and I will not forget it. // I trust everybody in this room. Let\'s not make me regret that.'],
    ['A','Then it\'s settled. Nobody says a word. // Good. Let\'s go out there and act like nothing happened.'],
    ['*','Vault. // Of course. // Not a word.']
  ]);
  S('hoh-room-hangout','social','crowd',['HOH Room'],{size:[4,6],anchor:'hoh',fx:{who:'all',warm:.5},when:c=>c.hoh&&c.count>=6},[
    ['A','Okay, I\'m officially declaring this the best room in the house. // Come in, come in! Make yourself at home. Everybody grab a seat.'],
    ['B','It\'s so much nicer than I imagined. Look at the view! // Okay, the bed. The BED. I need this bed.'],
    ['C','Is that the HOH basket? Can I look? // Did you read the letters yet?'],
    ['A','Don\'t touch the basket. Okay, you can look. // I\'ll read the letters at night. I want to savor it.'],
    ['*','This is amazing. // I could stay in here forever. // Don\'t let anyone know I was in here.'],
    ['B','Don\'t get used to this. I want it next week. // Okay, but seriously, how does it feel?'],
    ['A','Honestly? Nerve-wracking. Everyone wants something from me. // It\'s great, but I\'m always worried about the decisions.'],
    ['C','You\'re doing fine. Just stay true to yourself. // That\'s the cost of the key. Everybody looks at you differently.'],
    ['A','That\'s the thing. I\'m trying to remember who my real friends are. // I know. It\'s weird. Everybody\'s so nice.'],
    ['*','We\'ve got your back. // Ha! You can trust us. // Mostly.']
  ]);

  /* ===== drama with reasons, and the morning-after follow-ups ===== */
  S('nom-confrontation','drama','hohnom',['HOH Room','Living Room','Backyard — Patio','Bedroom'],{fx:{tense:1.6},makes:{type:'argument',label:'the nomination conversation'},when:c=>c.hasNoms&&c.hoh},[
    ['B','I need to talk to you. Right now. // Do you have a second? I\'m not going to yell. Probably.'],
    ['A','Sure. What\'s up? // I know what this is about. Go ahead.'],
    ['B','Why am I on the block? I thought we were good. // You put me up. After everything. I want to understand.'],
    ['A','It\'s not personal. It\'s a game move. // I had to make a decision. It came down to numbers.'],
    ['B','Don\'t say it\'s not personal. It\'s about me. It\'s always personal. // That\'s a line. And you know it.'],
    ['A','Okay. I put you up because I felt I couldn\'t trust where you were. // I put you up because I heard things, and I couldn\'t ignore them.'],
    ['B','Heard what? From who? You can\'t just say that and not tell me. // That\'s insulting. If you had a problem, you could have asked.'],
    ['A','I\'m not going to give names. But it was more than one person. // I didn\'t want it to come to this. But I felt cornered.'],
    ['B','You felt cornered? I\'m the one on the block! // That\'s not how friends act, and you know it.'],
    ['A','I\'m sorry you\'re upset. But I did what I thought was best. // I get that you\'re angry. I would be too.'],
    ['B','I\'m not asking for an apology. I\'m asking for the truth. // I just feel betrayed. That\'s the honest answer.'],
    ['A','The truth is I like you, but I\'m playing to win. // I didn\'t do this to hurt you. It\'s not a betrayal. It\'s a game.'],
    ['B','Fine. But I want you to know I\'m going to fight for my spot. // That\'s fine. But don\'t expect me to smile at you tomorrow.'],
    ['A','I wouldn\'t expect you to. // Fair enough. Do what you have to do.']
  ]);
  S('rumor-confront','drama','any',['Living Room','Backyard — Patio','Kitchen','Bedroom'],{x:'disliked',fx:{tense:1.4},makes:{type:'rumor',label:'what {X} has been telling people',x:'X'},when:c=>c.week>=2},[
    ['A','I need to ask you something and I need you to be straight with me. // We need to talk. Somebody said something and it\'s been eating at me all day.'],
    ['B','Okay. Go ahead. // That sounds ominous. What\'s going on?'],
    ['A','{X} told me you said I\'m the one people should be worried about. // I heard you\'ve been telling people I\'m playing everybody.'],
    ['B','That\'s not true. I would never say that. // I said no such thing. Who told you that?'],
    ['A','{X}. Straight to my face. // It doesn\'t matter who. It\'s going around.'],
    ['B','Then {X} is lying. Or twisting something I said. // Okay, think about it. Why would {X} tell you that? What does {X} get out of it?'],
    ['A','That\'s what I keep asking myself. But then I wonder if you\'re the one lying. // I don\'t know. That\'s why I\'m here.'],
    ['B','That hurts. I\'ve been straight with you since day one. // I get why you\'re upset. But you\'re accusing me of something I didn\'t do.'],
    ['A','Then prove it. // I\'m not accusing. I\'m asking. Big difference.'],
    ['B','How? I can\'t prove I didn\'t say something. // Let\'s go find {X} together and sort it out.'],
    ['A','I\'m not ready for that. I need to think. // That\'s a good idea. But not right now. I\'m too angry.'],
    ['B','Take your time. But please don\'t shut me out. // Okay. I\'m here when you\'re ready.']
  ]);
  S('behind-the-back','drama','any',['Kitchen','Living Room','Bedroom'],{x:'disliked',fx:{tense:1.5},makes:{type:'argument',label:'what was said behind someone\'s back'},when:c=>c.week>=2},[
    ['A','Can I ask what you said about me to {X} yesterday? // I need to know why you were talking about me.'],
    ['B','What are you talking about? // I don\'t know what you mean.'],
    ['A','{X} told me everything. You said I\'m too much. That I\'m exhausting. // I know what you said. You called me a liability.'],
    ['B','That\'s not what I said! I said I was tired. That\'s it. // I was venting! That\'s not the same as saying it to someone I trust.'],
    ['A','It sounded very specific when {X} said it. // You were venting about me. Behind my back. To someone who immediately told me.'],
    ['B','If {X} told you that, then {X} is stirring the pot. // I\'m sorry. That was wrong, and I shouldn\'t have said it. I\'m just stressed.'],
    ['A','It doesn\'t matter who told me. What matters is that you said it. // I\'m not mad you were stressed. I\'m mad you said it to someone else.'],
    ['B','Okay. You\'re right. But I didn\'t mean it the way it sounded. // I should have come to you. I\'m sorry.'],
    ['A','I need some space. // Right now, I don\'t know if I can trust you.'],
    ['B','I understand. But please don\'t shut me out forever. // Okay. I\'ll give you space. I just hope we can fix this.']
  ]);
  S('alliance-argument','drama','alliance',['Bedroom','Backyard — Patio','Storage Room','Living Room'],{size:[3,4],fx:{tense:1,who:'AB'},makes:{type:'argument',label:'the disagreement about the vote'},when:c=>c.week>=2&&c.count>=6},[
    ['A','Okay, I\'m going to be honest, I\'m frustrated. We said we\'d stick together, and I don\'t feel like that\'s happening. // I want to say something, and you\'re not going to like it.'],
    ['B','What are you talking about? We\'ve been loyal the entire time. // Say it. We\'re all adults.'],
    ['A','I heard one of us has been talking to the other side. // I think somebody in this group has a foot out the door.'],
    ['B','That\'s a serious accusation. Who? // That\'s ridiculous. You can\'t just say that without proof.'],
    ['C','Hold on. Let\'s not accuse anyone. We\'re all stressed. // We should talk about this calmly. We\'re on the same team.'],
    ['A','I\'m not accusing. I\'m asking for honesty. // Then explain why I keep seeing the same two people whispering.'],
    ['B','We\'re whispering because it\'s a house with cameras. Everyone whispers. // Because we\'re friends. Friends talk. That doesn\'t mean we\'re plotting.'],
    ['C','Okay, but it\'s a fair question, and we should answer it. Are we all still with this group? // Everybody say it out loud. Are we in or not?'],
    ['A','I\'m in. I\'ve always been in. // I\'m in, as long as I\'m not being lied to.'],
    ['B','Fine. I\'m in. But I don\'t love being interrogated. // I\'m in. But I\'m not going to apologize for talking to other people.'],
    ['C','Okay. That\'s the best we\'re going to get tonight. Let\'s sleep on it. // Let\'s take a breath. We\'ll figure it out in the morning.'],
    ['A','Fine. But this isn\'t over. // I hope so.']
  ]);
  S('comp-fight','drama','crowd',['Kitchen','Backyard — Patio','Living Room'],{size:[3,5],groupTense:true,hohNotInScene:true,fx:{tense:1,who:'AB'},makes:{type:'argument',label:'the competition argument'},when:c=>hasHoh(c)&&!!c.W.hohComp&&c.count>=6},[
    ['A','I\'m just going to say it. You didn\'t even try in that {hohcomp} comp. // Can we talk about the {hohcomp} comp? Because I\'m still upset.'],
    ['B','Excuse me? I gave it everything I had. // Wow. Okay. Go ahead and explain that.'],
    ['A','You dropped out the minute it got hard. That\'s not trying. // You stopped fighting at the first sign of trouble.'],
    ['B','I was exhausted. I\'m not a machine. // You\'re one to talk. You were done before I was.'],
    ['C','Okay, both of you, relax. It\'s over. {hoh} won. Let it go. // Not everything is a conspiracy. Some people are just tired.'],
    ['A','I\'m not letting it go. If you want to be on the same team, you have to show up. // I\'m not saying it\'s a conspiracy. I\'m saying I expected more.'],
    ['B','I do show up. I\'m the one who\'s been loyal this whole time. // That\'s not fair. I\'m doing my best.'],
    ['C','Look, none of us won. Stop blaming each other. {hoh} is the one we should be worried about. // We need to get along. The real threat is {hoh}.'],
    ['A','Fine. But I want it noted that I\'m disappointed. // Okay. I\'m done. But I\'m still annoyed.'],
    ['B','Noted. // Whatever. Can we move on?']
  ]);
  S('passive-aggressive','drama','crowd',['Kitchen','Living Room','Backyard — Patio'],{size:[4,6],groupTense:true,fx:{tense:.5,who:'AB'},when:c=>c.minute>=T(12)&&c.count>=6},[
    ['A','Oh, good, you\'re finally up. I made breakfast. For the people who were here. // Wow. Look who decided to join us.'],
    ['B','I was sleeping. That\'s a thing people do. // I wasn\'t aware there was a roll call.'],
    ['C','Can we all just have breakfast? Please? // Okay, who needs coffee? Let\'s all take a breath.'],
    ['A','I\'m just saying, some of us do the dishes. // I\'m just saying, it\'s nice when people help.'],
    ['B','Some of us do. I did them yesterday. Twice. // I\'m fine. Totally fine. Thanks for noticing.'],
    ['D','Wow, it is so cold in here. And not because of the AC. // The vibes in this kitchen are insane today.'],
    ['A','I\'m not going to start something. I\'m just going to eat. // Nobody\'s starting anything. I\'m just stating facts.'],
    ['B','Great. Eat. Enjoy. Don\'t choke. // Wonderful. So glad we cleared the air.'],
    ['C','Okay, I\'m going outside. Anybody want to join me? // Okay, this is fun. I\'m leaving.'],
    ['D','I\'ll go. I need air. // Right behind you.']
  ]);
  S('vent-long','gossip','close',['Bathroom','Bedroom','Backyard — Patio','Storage Room'],{x:'disliked',fx:{warm:.4},when:c=>c.week>=2},[
    ['A','I need to vent about {X}. Like, right now. // Okay, if I don\'t say this out loud, I\'m going to explode.'],
    ['B','Go. I\'m all ears. // Okay. What did {X} do?'],
    ['A','It\'s everything. {X} acts like everyone is beneath them. And I\'m sick of it. // {X} makes every conversation about {X}. I\'m so over it.'],
    ['B','Okay. But is that everything? Or is there something specific? // I get it. But what happened today?'],
    ['A','Today {X} told me to calm down. In front of everyone. // This morning, {X} walked past me and didn\'t say a word.'],
    ['B','That\'s not great. But maybe {X} didn\'t mean it? // Hmm. Are you sure that wasn\'t just a bad day?'],
    ['A','No. It\'s a pattern. I\'ve noticed it for days. // I don\'t think so. I\'ve seen this before.'],
    ['B','Okay. I believe you. But what do you want to do about it? // Do you want me to say something? Because I will.'],
    ['A','I don\'t know. I think I just need to put distance between us. // Don\'t say anything yet. I want to see if it keeps happening.'],
    ['B','That\'s smart. Don\'t blow up. It\'ll only help {X}. // That\'s fair. You don\'t want to give {X} a reason to say it\'s about you.'],
    ['A','You\'re right. Thank you for listening. // Thanks. I feel better already.']
  ]);
  S('you-have-changed','drama','frenemy',['Bedroom','Backyard — Patio','Storage Room','Kitchen'],{fx:{tense:.9,warm:.2},makes:{type:'argument',label:'what we said about how things have changed'},when:c=>c.week>=3},[
    ['A','Can I say something real? You\'ve changed since we got here. // Do you have a minute? I don\'t know how to say this nicely.'],
    ['B','Changed how? // That doesn\'t sound good.'],
    ['A','At the beginning, you were the person I trusted most. Now I don\'t know what you\'re thinking. // We used to talk about everything. Now it\'s all business.'],
    ['B','It\'s a game. That\'s what happens. // I\'ve been under a lot of pressure. It\'s not you.'],
    ['A','It feels like me. It feels like you\'re pulling away. // I know. But it still hurts.'],
    ['B','I\'m not pulling away. I\'m trying to survive. // I\'m sorry. I don\'t mean to.'],
    ['A','That\'s the problem. You\'re surviving, and I\'m left wondering if I\'m next. // I just want the old version of you back.'],
    ['B','I can\'t go back. And honestly, neither can you. // That version of me doesn\'t exist in here anymore.'],
    ['A','That\'s a sad thing to say. // I hate that. But I hear you.'],
    ['B','It\'s true, though. We both changed. // I\'m not saying we can\'t be friends. I\'m saying it\'s different.'],
    ['A','Yeah. I guess so. // I\'ll think about it.']
  ]);
  S('house-fight-noms','drama','crowd',['Living Room','Kitchen'],{size:[7,11],groupTense:true,hohNotInScene:true,noNoms:true,fx:{tense:1.6,who:'AB'},makes:{type:'argument',label:'the fight over the nominations'},when:c=>c.hasNoms&&c.noms.length>=2&&c.count>=8&&c.day!=='Thursday'},[
    ['A','I don\'t understand why {n1} is on the block. That makes no sense. // I want to know why {n1} and {n2} are the targets. Explain it to me.'],
    ['B','Because {hoh} made a decision. It\'s not your call. // Not everything has to be explained to you.'],
    ['A','It affects everybody. If we don\'t talk about it, we\'re just sheep. // This is a house, not a dictatorship.'],
    ['C','Can everybody please calm down? Shouting isn\'t going to change it. // Okay, listen. Nobody here wants to be on the block.'],
    ['B','I\'m not shouting. You\'re shouting. // I\'m just saying, if you want a say, win HOH.'],
    ['A','That\'s the dumbest thing I\'ve ever heard. // Wow. That\'s a great attitude.'],
    ['*','Both of you, stop. // This is so uncomfortable. // I\'m going to go outside.'],
    ['D','Honestly, this is why I stay out of it. // Everyone\'s on edge. It\'s week after week of this.'],
    ['C','We\'re all tired. We\'re all stressed. But we can\'t turn on each other. // Let\'s all take a breath.'],
    ['A','Fine. But I want it on record that I disagree. // Fine. I\'m done. But I\'m not forgetting this.'],
    ['B','Noted. // Whatever. Great.'],
    ['*','Okay, I\'m going to bed. // Yeah. Let\'s all cool off. // Wow. That was intense.']
  ]);
  S('house-meeting','drama','crowd',['Living Room','Kitchen'],{size:[8,12],groupTense:true,fx:{tense:.6,who:'AB'},when:c=>c.minute>=T(10)&&c.count>=9},[
    ['A','Okay, everybody, can I get your attention? We need to have a house meeting. // We need to talk about the kitchen. It\'s a disaster.'],
    ['B','What now? // Seriously? Right now?'],
    ['A','Somebody has been eating the food that\'s supposed to be for everyone. // The dishes. Somebody is not doing them. And I know who.'],
    ['C','Who? Name names. // That\'s a serious accusation. Do you have proof?'],
    ['A','I\'m not going to name names. But I\'ll tell you it\'s not me. // I don\'t need proof. I\'ve been cleaning up after the same people for a week.'],
    ['B','If you\'re going to accuse somebody, say it to their face. // Everyone is doing their part. Stop acting like you\'re the only one.'],
    ['*','I do the dishes! // I have never touched the good cheese. // Don\'t look at me.'],
    ['D','Okay, let\'s make a schedule. Everyone gets a day. // Let\'s do chores. Everyone writes their name on a list.'],
    ['A','That\'s fine. But I want it enforced. // Great. And if somebody skips, they do two days.'],
    ['B','You\'re the one who\'s going to break it first. // Fine. I\'m in. But I\'m taking Saturdays.'],
    ['*','Fair enough. // I\'ll sign up. // Can we please just eat?'],
    ['C','Okay. Meeting adjourned. Everyone behave. // Good. Thank you. That wasn\'t so hard.']
  ]);

  /* ===== follow-ups: the house remembers what already happened ===== */
  S('argument-makeup','emotional','thread',['Backyard — Patio','Bedroom','Kitchen','Backyard — Hammock'],{threadType:'argument',fx:{heal:2.2,warm:1.2},resolves:true,when:any},[
    ['A','Hey. Can we talk? About {rc}. // I\'ve been thinking about {rc} all day. I don\'t like how it ended.'],
    ['B','I don\'t either. I\'ve been trying to figure out what to say. // Same. I almost came to find you five times.'],
    ['A','I was really upset. And I took it out on you. // I was angry, and I think some of it wasn\'t even about you.'],
    ['B','I know. And I was defensive. I should have listened. // I think I was too, to be honest. I didn\'t want to hear it.'],
    ['A','I don\'t want a stupid fight to ruin this. // I\'d rather have you as a friend than be right.'],
    ['B','Me too. I\'m sorry for my part. // Honestly, same. I\'m sorry.'],
    ['A','Thank you. I\'m sorry too. // Okay. Come here. We\'re good?'],
    ['B','We\'re good. Let\'s not do that again. // We\'re good. But next time, I\'m yelling in the pool.'],
    ['A','Deal. And if I ever have a problem, I\'ll come to you first. // Ha! Deal. Seriously though, thank you.']
  ]);
  S('argument-cold','drama','thread',['Kitchen','Living Room','Backyard — Patio'],{threadType:'argument',fx:{tense:.9},escalates:true,when:any},[
    ['A','Don\'t. I don\'t want to talk right now. // Yeah, I\'m not doing this today.'],
    ['B','You can\'t avoid me forever. We live in the same house. // We have to talk eventually. About {rc}.'],
    ['A','Watch me. // I\'ll talk when I\'m ready.'],
    ['B','That\'s ridiculous. I\'m trying to fix it. // Fine. But it\'s going to get really awkward in here.'],
    ['A','You should have thought about that before. // It already is.'],
    ['B','Unbelievable. I try to be the bigger person, and you shut me out. // Okay. Whatever you want.'],
    ['A','You\'re the one who started it. // That\'s all I ask.'],
    ['B','Fine. I\'m done trying. // Then we\'re done here.']
  ]);
  S('rumor-resolved','emotional','thread',['Backyard — Patio','Kitchen','Bedroom'],{threadType:'rumor',fx:{heal:1.5,warm:1},resolves:true,when:any},[
    ['A','I talked to a couple of people about {rc}. I think I got it wrong. // I owe you an apology. About {rc}.'],
    ['B','Okay. I\'m listening. // Go ahead.'],
    ['A','I should have come to you instead of believing something I heard. // I jumped to conclusions. That\'s not who I want to be in here.'],
    ['B','I appreciate that. It hurt, honestly. // Thank you. I was worried you\'d never believe me.'],
    ['A','I\'m sorry. I trust you. I do. // I\'m sorry. It won\'t happen again.'],
    ['B','Then let\'s agree to talk to each other first. Always. // Okay. And if somebody says something about me, ask me.'],
    ['A','Deal. // Deal. And thank you.']
  ]);
  S('rumor-worse','drama','thread',['Living Room','Backyard — Patio','Kitchen'],{threadType:'rumor',fx:{tense:1.2},escalates:true,when:any},[
    ['A','I did some digging, and it just keeps getting worse. About {rc}. // I\'ve been thinking about {rc}. I\'m not buying your explanation.'],
    ['B','What are you talking about? We settled that. // I told you. It wasn\'t me.'],
    ['A','Three people told me the same thing. // Funny how everybody remembers it the same way.'],
    ['B','Because somebody is spreading it! You\'re falling for it. // You\'re making this bigger than it is.'],
    ['A','I\'m not making anything. I\'m listening to the facts. // Maybe. But I don\'t trust you right now.'],
    ['B','That\'s unfair. I\'ve done nothing wrong. // Then we have nothing left to talk about.'],
    ['A','I guess not. // Fine.']
  ]);
  S('secret-checkin','emotional','thread',['Backyard — Hammock','Bedroom','Backyard — Lounge chairs','Kitchen'],{threadType:'secret',fx:{warm:1.2,depth:3},resolves:true,when:any},[
    ['B','Hey. I\'ve been thinking about what you told me the other night. About {rc}. // I don\'t know if this is weird, but I wanted to check in on you.'],
    ['A','Oh. Thank you. I wasn\'t sure if I should\'ve said anything. // That means a lot. I thought I\'d overshared.'],
    ['B','You didn\'t. I\'m glad you trusted me. // Not at all. It made me feel closer to you.'],
    ['A','It\'s been on my mind. Some days it\'s better. Some days it\'s harder. // I\'ve been okay. A little better, actually, now that someone knows.'],
    ['B','If it gets heavy, come find me. Any time. // I\'m here. Even when it\'s three in the morning.'],
    ['A','I will. Thank you. I mean it. // You\'re a good friend. That\'s not something I say lightly.'],
    ['B','Come on. Let\'s go sit outside. // Okay. Let\'s get some air.']
  ]);
  S('cold-shoulder','drama','tension',['Kitchen','Living Room','Bedroom','Backyard — Patio'],{third:true,fx:{warm:.3},when:any},[
    ['C','Okay, what is going on between you and {B}? You walked right past each other. // Did you and {B} have a fight? The whole house is talking about it.'],
    ['A','Nothing. We\'re fine. // It\'s complicated.'],
    ['C','That\'s not an answer. Come on. // That\'s a lie and you know it.'],
    ['A','{B} said something I can\'t get past. I don\'t want to fight about it. // I\'m just trying to avoid it, okay? Easier that way.'],
    ['C','Avoiding it isn\'t going to fix it. // It\'ll fester. Trust me. I\'ve seen it.'],
    ['A','Maybe. But I\'m not ready to talk. // I know. I\'m just not there yet.'],
    ['C','Okay. But when you\'re ready, don\'t wait too long. // Fine. I\'ll leave it alone. For now.'],
    ['A','Thanks. I appreciate you not pushing. // I appreciate it. Really.']
  ]);
  S('friendship-grows','emotional','grown',['Backyard — Hammock','Backyard — Patio','Kitchen','Bedroom'],{marks:'grew',fx:{warm:1},when:c=>c.week>=3},[
    ['A','Can I tell you something kind of embarrassing? I didn\'t think we\'d be friends. // You know what\'s funny? On day one, I would never have guessed we\'d end up like this.'],
    ['B','Same! I thought you were intense. // Honestly, I thought you didn\'t like me. I was so wrong.'],
    ['A','I was intimidated, I think. You always seemed so together. // I was. But then we started talking, and I found out you\'re a total goof.'],
    ['B','Ha! I am a total goof. And a very good friend. // I can\'t believe it took us this long.'],
    ['A','It\'s kind of nice to find a real friend in a game like this. // Honestly, it\'s the best thing that\'s happened to me in this house.'],
    ['B','Same. Even if we have to compete eventually. // We\'ll figure that out. For now, I\'m just glad you\'re here.'],
    ['A','Me too. Come on, let\'s get food. // I\'ll get the snacks. You find the seats.']
  ]);
  S('friendship-drifts','drama','fell',['Bedroom','Backyard — Patio','Kitchen'],{marks:'fell',fx:{tense:.4},when:c=>c.week>=3},[
    ['A','Do you ever feel like we\'re not as close as we used to be? // Can I ask what happened to us?'],
    ['B','I\'ve noticed it too. I don\'t know what changed. // I wish I knew. It feels like we\'re always on opposite sides now.'],
    ['A','At the start we told each other everything. Now it\'s polite and careful. // It started with that argument, I think. We never really fixed it.'],
    ['B','Maybe not. But I\'m not sure how to go back. // I\'ve been trying. I really have.'],
    ['A','Me too. It\'s just hard when there\'s so much at stake. // I know. Everything feels like a game move.'],
    ['B','It\'s a shame. I really liked what we had. // I miss it. I do.'],
    ['A','Me too. Maybe it\'ll get better. // Let\'s see how the week goes.']
  ]);
  S('showmance-friends','gossip','crowd',['Kitchen','Bedroom','Backyard — Patio'],{size:[3,4],anchor:'flirtX',maxUses:3,when:c=>c.week>=2,fx:{warm:.3}},[
  ['B','Okay, I need to ask. What is going on with you and {X}? // Everybody in the house is talking about it. You can tell us.'],
  ['A','Nothing is going on! We\'re just friends. // We\'re just hanging out. It\'s not a big deal.'],
  ['C','You\'re blushing. // Nobody spends that much time together just as friends.'],
  ['A','Stop. I\'m not blushing. It\'s hot out here. // Okay, fine. We click. It\'s a connection. That\'s it.'],
  ['B','Aw. That\'s adorable. // I knew it. I called it last week.'],
  ['A','Don\'t make it weird. I don\'t want it to mess up my game. // Please don\'t say anything. We\'re keeping it low-key.'],
  ['C','We won\'t. Your secret\'s safe. // We\'re just happy for you. Seriously.'],
  ['B','But we\'re going to tease you. A lot. // But I want updates.']
]);

  /* ===== more of the house: gatherings, rituals and everyday chaos ===== */
  S('wake-up-chaos','social','crowd',['Kitchen','Living Room','Bedroom'],{size:[7,13],fx:{who:'all',warm:.3},when:c=>c.minute<T(12)},[
    ['A','Is it morning? Please tell me it\'s not morning. // Who turned the lights on? I will find you.'],
    ['B','It\'s almost noon. We\'ve been awake for hours. You\'re the only one who slept through the alarm. // I made coffee. You\'re welcome. Come get it.'],
    ['C','I\'m not a person until I\'ve had coffee. Don\'t talk to me. // Whoever finished the milk, I\'m coming for you.'],
    ['*','Good morning to everybody except the milk thief. // Is there any food left? // I heard somebody snoring until four.'],
    ['D','It was me. I know. I\'m sorry. I can\'t help it. // Okay, it wasn\'t me. It was definitely the person who\'s awake and pretending not to be.'],
    ['*','Ha! Confess. // We had a vote, and it was unanimous. // I put a pillow over my head.'],
    ['A','Can we make a real breakfast today? Everybody pitches in? // I\'ll do eggs if somebody else does toast.'],
    ['B','I call toast. And whoever messes up the toaster has to apologize publicly. // Done. I\'m on eggs. Nobody breathe on me.'],
    ['*','I\'ll set the table. // I\'ll do the dishes after, I promise. // Somebody check on the people still in the bedroom.'],
    ['C','Okay, this is actually a nice morning. // See? I can be a person.']
  ]);
  S('karaoke','fun','crowd',['Living Room','Backyard — Patio'],{size:[7,12],fx:{who:'all',warm:.5},when:c=>c.minute>=T(17)&&c.count>=7},[
    ['A','Okay, karaoke. Everyone has to sing one song. No excuses. // I\'m making a list. Who\'s going first? Raise your hand.'],
    ['B','I do not sing. I will hold your coats. // Not a chance. I\'m a professional when I\'m in the shower.'],
    ['C','Everybody sings. Rules are rules. // Come on. I\'ll go first if somebody else goes second.'],
    ['*','I\'ll go second. // I\'m picking a really sad song. // Somebody get the lyrics.'],
    ['C','Okay. Here I go. Nobody laugh. // Okay, I\'m going to sing it and I\'m not going to be good.'],
    ['*','You\'re doing great! // That was a note. I think. // Louder! Louder!'],
    ['B','Okay, fine. I\'ll go. But I\'m not looking at any of you. // Okay, my turn. And I\'m doing it with feeling.'],
    ['D','Oh no. // Somebody get a bucket. // Wait, that was actually good?'],
    ['*','I\'m crying. // Encore! // Okay, who\'s next?'],
    ['A','This is the best night we\'ve had in weeks. // Seriously. I\'m going to remember this.']
  ]);
  S('truth-or-dare','fun','crowd',['Backyard — Patio','Living Room','Backyard — Pool'],{size:[6,10],cluster:true,fx:{who:'all',warm:.4},when:c=>c.minute>=T(18)},[
    ['A','Truth or dare. Everybody plays, and nobody gets to pass. // Okay, we\'re playing truth or dare. Spin the bottle. Somebody find a bottle.'],
    ['B','This is a terrible idea. Count me in. // I\'m always a dare. Don\'t even ask.'],
    ['C','Okay, spin. It\'s pointing at {B}. Truth or dare? // {B}, you\'re up. Choose.'],
    ['B','Dare. Obviously. // Truth. I\'m scared of the dare.'],
    ['A','I dare you to do a runway walk across the entire living room. In a towel. // Okay, truth: what\'s the weirdest thing you\'ve done in this house?'],
    ['B','Fine. Watch and learn. // Okay. I\'ve talked to the plants. Twice. They didn\'t answer.'],
    ['*','That was incredible. // Ten out of ten. // I\'m never going to forget that.'],
    ['C','My turn! Spin it! // I want to go next. Bring it.'],
    ['*','Truth: who\'s your favorite person in here? // Dare: sing the national anthem. Loudly. // Truth: first thing you\'re doing when you leave?'],
    ['D','Oh, I\'m answering that last one. Pizza. Two of them. // Okay, I\'m doing the dare. Don\'t laugh.'],
    ['*','We\'re laughing. // This is the best. // Spin again.']
  ]);
  S('trivia-night','fun','crowd',['Living Room','Backyard — Patio'],{size:[6,11],fx:{who:'all',warm:.3},when:c=>c.minute>=T(15)},[
    ['A','House trivia. Everybody writes down one fact about themselves, and we guess who it is. // Okay, trivia: who knows the most about this house? Let\'s find out.'],
    ['B','I\'m going to win. I\'ve been paying attention. // This is a terrible idea. I can\'t even remember what we had for lunch.'],
    ['C','Okay, first one. "I have never been on a plane." Whose is that? // First fact: "I\'ve eaten the same breakfast every day for ten years." Who?'],
    ['*','Is that you? // That has to be {C}. // Oh, I know exactly who that is.'],
    ['D','Wow, you guys know me too well. Fine, it\'s me. // Not me. I\'m the plane person. It\'s a long story.'],
    ['A','Next one. "I once ate an entire birthday cake by myself." // Okay, "I\'ve cried at a commercial." Raise your hand if it\'s you.'],
    ['*','Me. No shame. // That\'s definitely {B}. // We all cried at that commercial.'],
    ['B','Okay, I\'m going to be honest, this is the most fun I\'ve had in days. // I\'m learning more about you people than I did in three weeks of talking.'],
    ['*','That\'s the point! // Do another one! // I\'m starting to like you all.'],
    ['C','Final round. Loser has to do everybody\'s dishes. // Okay, last one. And I\'m not telling you who wrote it.']
  ]);
  S('food-ran-out','drama','crowd',['Kitchen','Living Room'],{size:[7,12],fx:{tense:.4,who:'AB'},when:c=>c.minute>=T(12)&&c.count>=7},[
    ['A','Where did all the food go? We had a full shelf yesterday. // I swear somebody is hoarding snacks. I\'m not naming names.'],
    ['B','Don\'t look at me. I haven\'t touched anything. // If you\'re accusing me, say it to my face.'],
    ['C','Okay, okay. Nobody\'s accusing anybody. We just need a plan. // Can we all agree to share what\'s left?'],
    ['*','I was told there\'d be pizza. // Who ate the last of the cereal? // I\'m so hungry I could cry.'],
    ['A','It\'s not about the cereal. It\'s about respect. // It\'s about being fair. I\'ve been rationing for days.'],
    ['B','You\'re being dramatic. It\'s food. // That\'s fine. But if we run out, nobody gets to complain.'],
    ['D','Let\'s make a list. Everybody gets a portion, and nobody sneaks. // What if we do a house meeting? Everybody says what they\'ve eaten.'],
    ['*','I second that. // This is exactly what we need. // Honestly, I confess. I ate half a jar of peanut butter.'],
    ['*','I knew it! // Of course it was you. // I\'m not even mad. I\'m impressed.'],
    ['C','Fine. We start fresh tomorrow. Everybody gets a portion. // Okay. Let\'s agree. And let\'s hope the food comes soon.']
  ]);
  S('lights-out','emotional','crowd',['Bedroom','Living Room'],{size:[7,11],fx:{who:'all',warm:.6},when:late},[
    ['A','Is everybody awake? I can\'t sleep. // Okay, I know it\'s late, but can we talk for a minute?'],
    ['B','I\'m up. I can\'t turn my brain off. // Same. I keep thinking about tomorrow.'],
    ['*','I\'m up too. // Me. // Don\'t start without me.'],
    ['A','Do you guys ever feel like you\'re going to miss this place? Even the bad parts? // This house is going to feel so strange when it\'s over.'],
    ['B','Honestly, yes. Even the arguing. // I think about that every night. How we\'ll go back to regular life.'],
    ['C','I\'ll miss the late-night talks. And the snacks. And the people. // I\'ll miss feeling like I\'m part of something.'],
    ['*','Aw. // That\'s sweet. // I\'m going to cry. I swear.'],
    ['D','Okay, but you know what I won\'t miss? The snoring. // I won\'t miss the bathroom line.'],
    ['*','Ha! Hey! // That\'s fair. // Seriously, who is it?'],
    ['A','Okay. Let\'s try to sleep. Big day tomorrow. // Good night, everybody. Love you guys. Sort of.']
  ]);
  S('hot-tub-crowd','social','crowd',['Backyard — Hot Tub'],{size:[5,8],cluster:true,fx:{who:'all',warm:.5},when:c=>c.minute>=T(19)},[
    ['A','This is the best idea anybody\'s had all week. // Can we just stay in here forever?'],
    ['B','It\'s a little crowded, but I\'ll allow it. // Move your feet. This is my spot.'],
    ['C','What do you all miss the most from home? Besides your phone. // Okay, best food you\'re going to eat when you get out. Go.'],
    ['*','A cheeseburger. // My mom\'s cooking. // Real coffee. // My bed.'],
    ['D','I miss my dog. I know that\'s embarrassing. // My dog, too. Don\'t tell anyone.'],
    ['*','That\'s not embarrassing. // Aw. // I miss my dog, too. Weirdly.'],
    ['A','What do you think everyone\'s watching at home? // What do you think they\'re saying about us?'],
    ['B','They\'re probably yelling at their TVs. // I don\'t want to know. I\'m scared.'],
    ['*','Ha! Same. // I think my mom is crying. // I bet my friends are betting on me.'],
    ['C','Alright. Five more minutes, then I\'m getting out. // Not me. I\'m turning into a raisin on purpose.']
  ]);
  S('sunday-brunch','social','crowd',['Kitchen','Backyard — Patio'],{size:[7,12],fx:{who:'all',warm:.4},when:c=>c.day==='Sunday'&&c.minute<T(14)},[
    ['A','Okay, it\'s Sunday. We\'re doing brunch. Everyone gets a job. // Sunday brunch! Who\'s on pancakes?'],
    ['B','I\'ll do pancakes. But somebody has to flip. // I\'ll do bacon. Don\'t let anyone near my pan.'],
    ['C','I\'ll cut fruit. And I\'ll eat half while I do it. // I\'ll set the table. Somebody find more chairs.'],
    ['*','I\'ll make the coffee. // I can do eggs. // I\'ll sit here and supervise.'],
    ['D','Supervising isn\'t a job. // That\'s not a thing. Get up.'],
    ['*','It is a very important job. // I\'m just saying, somebody has to watch. // Okay, fine. I\'ll cut something.'],
    ['A','Everybody, sit. Let\'s eat. And no game talk until the plates are empty. // Okay. First one to mention nominations does the dishes.'],
    ['B','That\'s going to be a very short brunch. // Challenge accepted.'],
    ['*','Ha! // I\'ll behave. Mostly. // Pass the syrup.']
  ]);
  S('goodbye-eve','emotional','crowd',['Living Room','Backyard — Patio','Kitchen'],{size:[7,12],noNoms:true,fx:{who:'all',warm:.6},when:c=>c.day==='Wednesday'&&c.minute>=T(19)&&c.hasNoms&&c.noms.length>=2&&c.hasEviction&&c.count>=7},[
    ['A','I don\'t know what\'s going to happen tomorrow, but I want to say something before it does. // Can everyone come in here? I just want us all in one place.'],
    ['B','That sounds ominous. // Okay. What\'s going on?'],
    ['A','Nothing. I just don\'t want tomorrow to be the end of everything we\'ve built. Whoever goes, they\'re still one of us. // I think we should all say something nice about {n1} and {n2}. Both of them.'],
    ['C','That\'s a good idea. {n1}, you\'ve been so kind. You always made me laugh when I needed it. // I agree. {n2}, you\'re one of the most real people I\'ve met.'],
    ['*','Same. // We love you both. // Seriously. // This isn\'t goodbye. Not yet.'],
    ['D','Okay, now I\'m crying. // I hate this part of the week. Every single time.'],
    ['*','Come here. // Group hug. // Whatever happens tomorrow, you\'re family.'],
    ['A','Okay. Enough. Let\'s get through this. Together. // Okay. I\'m going to bed. Love you all.']
  ]);
  S('hometown-stories','personal','crowd',['Backyard — Lounge chairs','Living Room','Backyard — Patio'],{size:[4,7],cluster:true,fx:{who:'all',warm:.5},when:evening},[
    ['A','Tell me about where you grew up. Everybody. Go. // Okay, I\'m curious. What was it like where you grew up?'],
    ['B','I grew up in {B.house}. It was loud, but I loved it. // It was a small place. Everybody knew everybody. I couldn\'t get away with anything.'],
    ['C','Mine was the opposite. {C.house}. Honestly, it made me independent. // I grew up in {C.house}. It made me who I am.'],
    ['*','That\'s so different from mine. // I love that. // I can picture it.'],
    ['A','What\'s the first thing you do when you get home? // What\'s something you miss that you don\'t get anywhere else?'],
    ['B','Hug my family. Then eat. Then sleep for three days. // Honestly, I\'d go sit on my porch. That\'s it.'],
    ['C','I\'d walk around my neighborhood. Every street. // Call my grandparents. They\'ve been watching every minute.'],
    ['*','Same. // That\'s so sweet. // I\'m going to cry.'],
    ['D','This is why I like these nights. We\'re all just people. // Sometimes I forget I\'m in a game and not just in a really weird summer camp.']
  ]);
  S('prank-war','fun','crowd',['Kitchen','Bedroom','Living Room'],{size:[4,8],cluster:true,fx:{who:'all',warm:.4},when:c=>c.minute>=T(11)},[
    ['A','Okay, I have a plan. Everybody keep a straight face. // Shh. Nobody say anything. {B} is coming.'],
    ['B','Why are you all being weird? What did you do? // What\'s going on? Why is everyone staring at me?'],
    ['C','Nothing. We\'re just happy to see you. // Nothing at all. Go ahead, sit down.'],
    ['*','Yeah, sit! // We saved you a seat. // Totally normal.'],
    ['B','Okay, I\'m not sitting. Something is off. // I don\'t trust any of you.'],
    ['A','Fine. But if you don\'t sit, you\'ll never know. // Suit yourself. Your loss.'],
    ['*','Ha! // He\'s not falling for it. // Somebody push him.'],
    ['B','What did you do to my bed? Oh my god. // If this is what I think it is, I\'m getting revenge.'],
    ['C','It\'s just a little water. // It\'s a harmless joke. Don\'t be so dramatic.'],
    ['*','We\'re so dead. // Run! // I\'m not involved. I was never here.']
  ]);
  S('three-way-talk','gossip','crowd',['Kitchen','Backyard — Patio','Bedroom'],{size:[3,4],cluster:true,x:'disliked',y:true,fx:{who:'AB',warm:.3},when:c=>c.week>=2},[
    ['A','Okay, I\'m only going to say this once, with only the three of us. I think {X} and {Y} are working together. // Can I run something by you guys? I think {X} and {Y} have been spending a lot of time together.'],
    ['B','I\'ve noticed too. They always seem to end up in the same room. // I thought it was just me. They\'re definitely close.'],
    ['C','Close, or working together? Those aren\'t the same thing. // They could just be friends. Not everything is a conspiracy.'],
    ['A','Maybe. But look at who they\'re talking to, and who they\'re ignoring. // True. But look at the timing. Every time something happens, they\'re together.'],
    ['B','That\'s fair. And if they are, that changes our math. // Okay. That\'s a pattern. I don\'t love it.'],
    ['C','So what do we do? Just watch? // Do we say something to them?'],
    ['A','We watch. We don\'t say anything. If it\'s real, it\'ll show. // We stay friendly. And we count our own votes.'],
    ['B','Okay. Agreed. And nobody tells anyone we talked about it. // Smart. I like it.']
  ]);

  /* ===== the whole house is talking: speculation, reactions, circles ===== */
  S('house-speculation','strategy','crowd',['Living Room','Kitchen','Backyard — Patio'],{size:[6,10],hohNotInScene:true,fx:{who:'all',warm:.2},when:c=>c.hoh&&!c.hasNoms&&c.count>=8},[
    ['A','Okay, I\'m just going to say it out loud, because we\'re all thinking it. Who is {hoh} putting up? // Anybody know anything about the noms? Because I\'ve got nothing.'],
    ['B','I heard {hoh} wants to keep it quiet until the ceremony. // I think {hoh} is going to surprise everyone.'],
    ['C','Everybody\'s guessing. It\'s going to be someone nobody expects. // I don\'t care who it is, as long as it\'s not me.'],
    ['*','That\'s what everybody says. // I\'ve been nice to {hoh} all day. // I made {hoh} breakfast. I\'m hoping that counts.'],
    ['D','The safe ones are whoever {hoh} spends the most time with. // Look at who gets invited upstairs. That\'s the safe list.'],
    ['A','So who\'s been invited upstairs? // That\'s not a good sign for the people who haven\'t.'],
    ['*','I\'ve been up there twice. // I haven\'t. Should I be worried? // Ha! Yes.'],
    ['B','Everybody stay calm. We\'ll know soon enough. // Panicking doesn\'t help. Eat something.'],
    ['*','Easy for you to say. // I\'m not hungry. // I need to sit down.']
  ]);
  S('house-nom-reaction','strategy','crowd',['Living Room','Kitchen','Backyard — Patio'],{size:[6,10],hohNotInScene:true,noNoms:true,fx:{who:'all',warm:.2},when:c=>c.hasNoms&&c.noms.length>=2&&c.hoh&&!c.vetoDone&&c.count>=8&&(c.day==='Friday'||c.day==='Saturday')},[
    ['A','So it\'s {n1} and {n2}. That was not what I expected. // Okay, can we talk about {n1} and {n2}? Because I\'m shocked.'],
    ['B','Honestly, I\'m not surprised about {n1}. It makes sense for {hoh}. // I thought {hoh} would go bigger.'],
    ['C','{n2} is the one that surprised me. I thought they were friends. // It\'s a weird pair. I can\'t tell what the plan is.'],
    ['*','The plan is probably the Veto. // It depends on who plays. // I think it\'s a pawn situation.'],
    ['D','Or it\'s not a pawn. And {hoh} actually wants one of them out. // We shouldn\'t guess. We should watch who {hoh} talks to.'],
    ['A','Either way, we need the Veto to land on the right person. // This week is going to be tense.'],
    ['*','Are we sure nobody told us anything? // I\'m a little relieved, I\'ll be honest. // Me too, and I feel terrible about it.'],
    ['B','Don\'t feel terrible. This is how the game works. // Go be nice to {n1} and {n2}. They need friends right now.']
  ]);
  S('house-pov-watch','strategy','crowd',['Living Room','Kitchen','Backyard — Patio'],{size:[5,9],povNotInScene:true,fx:{who:'all',warm:.2},when:c=>c.povDone&&!c.vetoDone&&c.pov&&c.count>=7},[
    ['A','Okay, everybody keep an eye on {pov}. Whatever {pov} says next matters. // Has anybody talked to {pov} since the Veto?'],
    ['B','Not yet. {pov} went straight upstairs. // {pov} is being very quiet.'],
    ['C','That\'s the smart move. Everybody\'s going to lobby. // That\'s a lot of pressure. I wouldn\'t want to be {pov}.'],
    ['*','I wouldn\'t. // I\'d use it on the nicest person. // I\'d just enjoy it for a minute.'],
    ['D','Does anybody know what {pov} is thinking? // I\'ve got a feeling {pov} is going to surprise us.'],
    ['A','If {pov} uses it, who goes up? That\'s the real question. // If {pov} doesn\'t use it, then nothing changes. That might be worse.'],
    ['*','I\'m not going to say a word. // Everyone stay calm. // We\'ll know Monday.'],
    ['B','Right. Let\'s not chase. Let {pov} breathe. // Let\'s all just eat dinner and act normal.']
  ]);
  S('eviction-eve-chatter','strategy','crowd',['Living Room','Kitchen','Backyard — Patio'],{size:[5,9],noNoms:true,fx:{who:'all',warm:.2},when:c=>c.hasEviction&&c.noms.length>=2&&(c.day==='Wednesday'||c.day==='Thursday-pre-eviction')&&c.count>=7},[
    ['A','Does anybody actually know who\'s going home tomorrow? Because I can\'t tell. // I\'ve heard three different versions today. It\'s impossible to know.'],
    ['B','I think it\'s close. A lot of people are saying they\'re undecided. // Everyone\'s lying to somebody. That\'s the only thing I\'m sure of.'],
    ['C','What do you all want to happen? Honestly. // Who do you want to see stay? Not who you\'re voting for. Who you want.'],
    ['*','I want {n1} to stay. // I want {n2} to stay. // I want a quiet week.'],
    ['D','You can\'t want both. One of them has to go. // That\'s the cruel part. They\'re both good people.'],
    ['*','That\'s true. // It\'s so hard. // I hate this part.'],
    ['A','Whatever happens, let\'s be kind to whoever goes. // Whoever leaves, let\'s send them out with love.'],
    ['B','Agreed. Let\'s try to sleep. // Everybody breathe. It\'ll be over tomorrow.']
  ]);
  S('gossip-circle','gossip','crowd',['Kitchen','Backyard — Patio','Bedroom','Backyard — Lounge chairs'],{size:[4,7],cluster:true,x:'disliked',fx:{who:'AB',warm:.2},when:c=>c.week>=2},[
    ['A','Okay, nobody repeat this. But did you see what {X} did today? // I have to tell somebody about {X}.'],
    ['B','What did {X} do now? // Oh no. What happened?'],
    ['A','{X} walked into the kitchen, looked at all of us, and said "must be nice." Just like that. // {X} spent twenty minutes telling me everybody else is playing wrong.'],
    ['C','That is so {X}. // That tracks. {X} has been strange all week.'],
    ['*','I noticed that too. // Honestly, I don\'t know why anyone is surprised. // I like {X}, but that\'s a lot.'],
    ['D','Careful. Some of you are going to be in the same alliance as {X} eventually. // Be careful what you say. Walls have ears. Also cameras.'],
    ['*','Ha! True. // We\'re all being filmed. // Whatever, I stand by it.'],
    ['A','Fine. Subject change. What are we having for dinner? // Okay. Lesson learned. Let\'s talk about food.']
  ]);
  S('advice-circle','personal','crowd',['Bedroom','Backyard — Lounge chairs','Backyard — Patio'],{size:[4,6],cluster:true,fx:{who:'all',warm:.6},when:evening},[
    ['A','Can I ask for advice? And everybody has to be honest. // I need a group opinion. Don\'t laugh.'],
    ['B','Go ahead. // Okay. I\'m listening.'],
    ['A','There\'s somebody in here I really click with, and I don\'t know if it\'s real or if it\'s just because we\'re stuck in a house. // I think I\'m developing feelings for someone. I don\'t know if I should say something.'],
    ['C','Do you trust them? That\'s the most important part. // What does your gut say? Not your brain. Your gut.'],
    ['A','I do. But I\'m scared it\'ll mess up my game. // My gut says yes. My brain says no.'],
    ['*','Then go with your gut. // I\'ve seen people regret not saying anything. // Just don\'t do it in front of the whole house.'],
    ['D','Honestly, everything about this house is magnified. You\'re not crazy for feeling something. // Take it slow. Get to know them better first.'],
    ['A','Thank you. All of you. That actually helps. // I knew I could count on you guys.'],
    ['*','Anytime. // Tell us everything. // Good luck.']
  ]);
  S('cheer-up-circle','emotional','crowd',['Bedroom','Living Room','Backyard — Patio'],{size:[4,7],cluster:true,fx:{who:'all',warm:.7},when:any},[
    ['B','Hey. Are you okay? You\'ve been quiet all day. // We\'ve been worried about you. Come sit with us.'],
    ['A','I\'m fine. I just need a minute. // I\'m just tired. And homesick. And nervous.'],
    ['C','You don\'t have to be fine. You\'re allowed to have a bad day. // Come here. Tell us what\'s going on.'],
    ['A','It\'s everything. The game, the pressure, being away from my people. It all caught up with me. // I just feel like I\'m always on, and I\'m so tired of it.'],
    ['*','We\'ve all been there. // You\'re not alone. // That\'s what we\'re here for.'],
    ['D','Do you want a hug? Or do you want me to make you laugh? Or both? // I can do the voice thing if you want.'],
    ['A','Both. Please. // Okay, do the voice thing.'],
    ['*','Ha! // I\'ll go get snacks. // I\'ll put on music.'],
    ['A','Thank you. Seriously. You guys are the reason I\'m still here. // I feel so much better. Thank you.']
  ]);
  S('alliance-big-meeting','alliance','alliance',['Bedroom','Backyard — Patio','Storage Room','Living Room'],{size:[5,8],fx:{who:'all',warm:.3},when:c=>c.alliances.some(x=>x.members.length>=5)&&c.week>=2},[
    ['A','Okay, everybody here? Let\'s do a check-in. Where is everybody\'s head this week? // Thanks for coming. I want to make sure we\'re all on the same page.'],
    ['B','I\'m good. I\'m with the group. I just don\'t love how loud some people are getting. // I\'m solid. But I want to talk about who\'s outside this group and still dangerous.'],
    ['C','That\'s the thing. We\'re the biggest group in the house. Everybody can see us. // The bigger we get, the more of a target we become.'],
    ['D','So what do we do? Break up the optics? Sit apart at dinner? // Honestly, we need to look less like a group.'],
    ['*','That\'s smart. // I hate it, but it\'s smart. // How do we do that without looking suspicious?'],
    ['A','We spread out. Sit with other people. Be friendly. But we stay loyal. // We act like friends with everybody. And the votes stay with us.'],
    ['B','What if somebody starts a rumor to split us? // And what about the quiet ones? Can we trust all of them?'],
    ['*','That\'s what I\'m worried about. // I trust everybody here. For now. // Let\'s all agree to bring problems to the group.'],
    ['C','Deal. If anybody hears something, we meet here. // Good. Same time tomorrow. Everybody keep their eyes open.']
  ]);

  /* ===== Summer of Temptation: highlight-only scenes (no scripted dialogue) ===== */
  S('temp-optin-debate','strategy','crowd',['Living Room','Kitchen','Backyard — Patio','Bedroom'],{hlOnly:true,size:[3,5],cluster:true,fx:{who:'AB',warm:.2},when:c=>c.tempWeek&&!c.tempCompDone&&c.day==='Friday'&&c.minute<T(14)},[]);
  S('temp-optin-call','strategy','crowd',['Living Room','Kitchen','Backyard — Patio'],{hlOnly:true,size:[4,8],fx:{who:'all',warm:.1},when:c=>c.tempWeek&&!c.tempCompDone&&c.day==='Friday'&&c.minute<T(14,5)},[]);
  S('temp-hoh-plan','strategy','hoh',['HOH Room','Backyard — Patio'],{hlOnly:true,when:c=>c.tempCompDone&&!c.hasNoms&&c.hoh&&c.tempWinner&&c.tempLoser&&c.day==='Friday'},[]);
  S('hex-speculate','strategy','close',['Bedroom','Bathroom','Backyard — Patio','Storage Room'],{hlOnly:true,when:c=>c.hexKnown&&!c.hexLast&&c.hexHolder},[]);
  S('hex-last-week','strategy','crowd',['Bedroom','Backyard — Patio','Storage Room'],{hlOnly:true,size:[3,5],cluster:true,when:c=>c.hexLast&&!!c.hexHolder},[]);
  S('battle-rumor','strategy','crowd',['Living Room','Kitchen','Backyard — Patio','Bedroom'],{hlOnly:true,size:[3,6],cluster:true,when:c=>c.battleComing&&c.week>=2&&c.week<=3},[]);
  S('returnee-revenge','strategy','any',['Bedroom','Backyard — Patio','Bathroom','Living Room'],{hlOnly:true,when:c=>!!c.returnee&&c.week>=4&&c.week<=7&&!(c.day==='Thursday'&&c.minute<T(23)),needReturnee:true},[]);
  S('den-speculate','strategy','crowd',['Living Room','Kitchen','Backyard — Patio'],{hlOnly:true,size:[3,6],cluster:true,when:c=>!!c.denToday&&c.day==='Friday'&&c.minute<T(16)},[]);
  S('tree-speculate','strategy','crowd',['Bedroom','Backyard — Patio','Storage Room'],{hlOnly:true,size:[3,5],cluster:true,when:c=>c.treeWeek&&!!c.W.tree&&c.hasNoms},[]);

  /* ---------- filling a scene with real people ---------- */
  const ROLES='ABCDEFGHIJKL'.split('');
  const BIO_KEYS=['famrole','sib','house','kid','fear','dream','embar','regret','love','talent','peeve','comfort','proud'];
  function sceneTokens(c,P){
    const t={};
    ROLES.forEach(r=>{if(P[r]){t[r]=nick(P[r]);const b=bioFor(c.s,P[r]);BIO_KEYS.forEach(k=>{t[r+'.'+k]=b[k];});}});
    if(P.X)t.X=nick(P.X);
    if(P.Y)t.Y=nick(P.Y);
    if(P.list)t.crowd=String(P.list.length);
    if(c.hoh)t.hoh=nick(c.hoh);
    c.hohNoms.forEach((h,i)=>{t['hn'+(i+1)]=nick(h);});
    c.noms.forEach((h,i)=>{t['n'+(i+1)]=nick(h);});
    if(c.noms.length)t.noms=joinNames(c.noms.map(nick));
    const other=c.noms.filter(h=>h.id!==P.A?.id&&h.id!==P.B?.id)[0];if(other)t.other=nick(other);
    if(c.pov)t.pov=nick(c.pov);
    if(c.repl)t.repl=nick(c.repl);
    if(c.saved)t.saved=nick(c.saved);
    if(c.prevOut)t.out=nick(c.prevOut);
    if(c.returnee)t.returnee=nick(c.returnee);
    if(c.prevHexUser)t.hexuser=nick(c.prevHexUser);
    if(c.selfEvicted)t.selfev=nick(c.selfEvicted);
    if(c.tempWinner)t.tempwin=nick(c.tempWinner);
    if(c.tempLoser)t.temploser=nick(c.tempLoser);
    if(c.backdoorTarget)t.bd=nick(c.backdoorTarget);
    if(c.W.entry){const e=c.s.houseguests.find(p=>p.id===c.W.entry.entrantId);if(e)t.entrant=nick(e);}
    if(c.povPlayers.length)t.pp=joinNames(c.povPlayers.map(nick));
    if(c.W.evict&&c.hasEviction){const g=c.s.houseguests.find(p=>p.id===c.W.evict.evictedId);const st=c.noms.filter(h=>g&&h.id!==g.id);if(g)t.goer=nick(g);if(st.length)t.stayer=joinNames(st.map(nick));}
    if(P.alliance)t.ally=P.alliance.name||'the alliance';
    if(P._thread)t.rc=P._thread.label;
    if(c.W.hohComp)t.hohcomp=c.W.hohComp;
    if(c.W.povComp&&c.povDone)t.povcomp=c.W.povComp;
    return t;
  }
  function fill(str,tok){let bad=false;const out=str.replace(/\{(\w+(?:\.\w+)?)\}/g,(m,k)=>{if(tok[k]==null){bad=true;return m;}return tok[k];});return bad?null:out;}

  /* ---------- choosing who is in a scene ---------- */
  function weightOf(p,U){return 1/(1+1.5*(U.app[p.id]||0)+.15*(U.total[p.id]||0));}
  function wpick(list,wf){
    if(!list.length)return null;
    const ws=list.map(wf),sum=ws.reduce((a,b)=>a+b,0);if(!(sum>0))return pick(list);
    let r=Math.random()*sum;for(let i=0;i<list.length;i++){r-=ws[i];if(r<=0)return list[i];}return list[list.length-1];
  }
  function excludedIds(c,sc){
    const ex=new Set();
    if(sc.hohNotInScene&&c.hoh)ex.add(c.hoh.id);
    if(sc.povNotInScene&&c.pov)ex.add(c.pov.id);
    if(sc.needHex&&c.prevHexUser)ex.add(c.prevHexUser.id);
    if(sc.needReturnee&&c.returnee)ex.add(c.returnee.id);
    if(sc.needTemp){if(c.tempWinner)ex.add(c.tempWinner.id);if(c.tempLoser)ex.add(c.tempLoser.id);}
    if(sc.needEntry&&c.W.entry)ex.add(c.W.entry.entrantId);
    if(sc.needOut)c.noms.forEach(h=>ex.add(h.id));
    if(sc.notPlayers)c.povPlayers.forEach(h=>ex.add(h.id));
    if(sc.noNoms)c.noms.forEach(h=>ex.add(h.id));
    if(sc.replNotInScene&&c.repl)ex.add(c.repl.id);
    if(sc.noHohNoms&&c.hohNoms)c.hohNoms.forEach(h=>ex.add(h.id));
    if(sc.replNotInScene&&c.saved)ex.add(c.saved.id);
    return ex;
  }
  function ready(c,sc){
    if(sc.when&&!sc.when(c))return false;
    if(sc.needPlayers&&!c.povPlayers.length)return false;
    if(sc.needReturnee&&!c.returnee)return false;
    if(sc.needToad&&!c.toads.length)return false;
    if(sc.needHex&&!c.prevHexUser)return false;
    if(sc.needSelf&&!c.selfEvicted)return false;
    if(sc.needEntry&&!c.W.entry)return false;
    if(sc.needBracelets&&!c.W.bracelets)return false;
    if(sc.needTemp&&!(c.tempWinner&&c.tempLoser))return false;
    if(sc.needOut&&!(c.hasEviction&&c.W.evict&&c.noms.length>=2))return false;
    if(sc.needVote&&!(c.hasEviction&&c.noms.length>=2))return false;
    if(sc.needEndgame&&c.count>7)return false;
    if(sc.needJury&&c.count>12)return false;
    if(sc.needPrevVote&&!(c.prevOut&&c.prevVotes.length))return false;
    if(sc.needTwoNoms&&c.noms.length<2)return false;
    if(sc.needAllyNom&&!c.alliances.length)return false;
    if(sc.needAllyHohNom&&!(c.hoh&&c.alliances.length&&c.hohNoms.length))return false;
    if(sc.needHoh&&!c.hoh)return false;
    if(sc.needPov&&!c.pov)return false;
    if(sc.needNoms&&!c.noms.length)return false;
    if(sc.needBday&&!c.s.houseguests.some(p=>c.activeIds.includes(p.id)&&bioFor(c.s,p).bdayWeek===c.week))return false;
    if(sc.size&&c.count<sc.size[0])return false;
    if(sc.maxUses&&c._U&&(c._U.fam[sc.family]||0)>=sc.maxUses)return false;
    return true;
  }
  const threatOf=p=>{const r=p.ratings||{};return ((r.strategic||50)+(r.social||50)+(r.physical||50)*.8+(r.mental||50)*.8)/3.6;};
  const sizeOf=sc=>sc.size||({solo:[1,1],group:[3,5],alliance:[3,4],allynom:[3,3]}[sc.pair])||[2,2];
  const ROLE_OF=(P,p)=>ROLES.find(r=>P[r]&&P[r].id===p.id);

  function choose(c,sc,U){
    const ex=excludedIds(c,sc);
    const people=c.active.filter(p=>!ex.has(p.id));
    const s=c.s,P={};
    const W2=p=>weightOf(p,U);
    const ft=(a,b)=>ftone(U,a,b);
    const inPeople=h=>people.some(p=>p.id===h.id);
    const byId=id=>people.find(p=>p.id===id)||null;
    // Anybody who is upset with someone does not casually hang out with them (feed memory).
    const tw=(a,b)=>{const t=peekBond(U,a,b).tension;if(FRIENDLY_KINDS.has(sc.kind))return t>=1.5?.05:1;if(sc.kind==='drama')return 1+t*1.2;return 1;};
    const soloA=()=>{
      let a=null;
      if(sc.isDenHolder){a=c.W.den&&people.find(p=>p.id===c.W.den.winnerId);}
      else if(sc.isCursed){a=c.W.den&&c.W.den.powerId==='pendant'&&c.W.den.cursedId&&people.find(p=>p.id===c.W.den.cursedId);}
      else if(sc.isTreeHolder){a=c.W.tree&&people.find(p=>p.id===c.W.tree.winnerId);}
      else if(sc.isHexHolder){a=c.W.hex&&people.find(p=>p.id===c.W.hex.winnerId);}
      else if(sc.isTempLoser){a=c.tempLoser&&people.find(p=>p.id===c.tempLoser.id);}
      else if(sc.isFirstPress){a=c.W.firstPress&&people.find(p=>p.id===c.W.firstPress.winnerId);}
      else if(sc.isReturnee){a=c.returnee&&people.find(p=>p.id===c.returnee.id);}
      else if(sc.hohIsA){a=c.hoh&&people.find(p=>p.id===c.hoh.id);}
      else if(sc.povIsA){a=c.pov&&people.find(p=>p.id===c.pov.id);}
      else if(sc.flirtA){const pr=people.filter(a1=>people.some(b=>b.id!==a1.id&&(flirtScore(s,a1,b)>=55||romanceBoost(s,a1,b))));a=wpick(pr,W2);}
      else if(sc.nomIsA){a=wpick(c.noms.filter(inPeople),W2);}
      else a=wpick(people,W2);
      return a||null;
    };
    const modeTone=m=>m==='close'?['close']:m==='tense'?['tense']:m==='frenemy'?['frenemy','tense']:m==='neutral'?['neutral','frenemy']:null;
    const pm=sc.pair;
    if(pm==='solo'){P.A=soloA();if(!P.A)return null;}
    else if(pm==='hoh'){if(!c.hoh)return null;P.A=c.hoh;P.B=wpick(people.filter(p=>p.id!==c.hoh.id),p=>W2(p)*(1+Math.max(0,socialScore(s,c.hoh,p))/40)**2);}
    else if(pm==='hohnom'){
      if(!c.hoh)return null;const pool=c.noms.filter(h=>h.id!==c.hoh.id&&inPeople(h));if(!pool.length)return null;
      P.A=c.hoh;P.B=wpick(pool,W2);const t=ft(P.A,P.B);if(sc.needTense&&!(t==='tense'||t==='frenemy'))return null;
    }
    else if(pm==='nomfriend'){
      const pool=sc.replIsA?(c.repl?[c.repl]:[]):c.noms;P.A=wpick(pool.filter(inPeople),W2);if(!P.A)return null;
      const cand=people.filter(p=>p.id!==P.A.id&&!c.noms.some(n=>n.id===p.id));
      P.B=wpick(cand,p=>W2(p)*(1+Math.max(0,socialScore(s,P.A,p))/25)**2*(ft(P.A,p)==='close'?3:1));
    }
    else if(pm==='nomvoter'){
      P.A=wpick(c.noms.filter(inPeople),W2);if(!P.A)return null;
      const cand=people.filter(p=>p.id!==P.A.id&&p.id!==c.hoh?.id&&!c.noms.some(n=>n.id===p.id)&&(!sc.voteTalk||c.voteOf(p.id)));
      P.B=wpick(cand,p=>W2(p)*(1+Math.max(0,socialScore(s,P.A,p))/30));
    }
    else if(pm==='povnom'){if(!c.pov)return null;P.A=c.pov;P.B=wpick(c.noms.filter(h=>h.id!==c.pov.id&&inPeople(h)),W2);}
    else if(pm==='povhoh'){if(!c.pov||!c.hoh)return null;P.A=c.pov;P.B=c.hoh;}
    else if(pm==='prevvote'){
      if(!c.prevOut||!c.prevVotes.length)return null;
      const outId=c.prevOut.id;
      const votedOut=c.prevVotes.filter(v=>v.targetId===outId).map(v=>v.voterId);
      const others=c.prevVotes.filter(v=>v.targetId!==outId).map(v=>v.voterId);
      const as=people.filter(p=>(sc.sameVote?votedOut:others).includes(p.id));if(!as.length)return null;
      P.A=wpick(as,W2);const bs=people.filter(p=>votedOut.includes(p.id)&&p.id!==P.A.id);if(!bs.length)return null;
      P.B=wpick(bs,p=>W2(p)*(sc.sameVote?1+Math.max(0,socialScore(s,P.A,p))/30:1));
    }
    else if(pm==='hohsafe'){
      if(!c.hoh)return null;const bad=new Set([...c.hohNoms.map(h=>h.id),c.backdoorTarget?.id].filter(Boolean));
      const cand=people.filter(p=>p.id!==c.hoh.id&&!bad.has(p.id)&&ft(c.hoh,p)==='close');if(!cand.length)return null;
      P.A=c.hoh;P.B=wpick(cand,W2);
    }
    else if(pm==='nompair'){
      const nn=c.noms.filter(inPeople);if(nn.length<2)return null;
      const pr=shuffle(nn).slice(0,2);P.A=pr[0];P.B=pr[1];
    }
    else if(pm==='allynom'){
      const cands=[];c.alliances.forEach(x=>{const ms=x.members.filter(inPeople);const nm=ms.filter(m=>c.noms.some(n=>n.id===m.id));const rest=ms.filter(m=>!c.noms.some(n=>n.id===m.id)&&m.id!==c.hoh?.id);if(nm.length&&rest.length>=2)cands.push({x,nm,rest});});
      if(!cands.length)return null;const k=pick(cands);P.A=pick(k.nm);const r=shuffle(k.rest);P.B=r[0];P.C=r[1];P.alliance=k.x.a;
    }
    else if(pm==='allyhohnom'){
      if(!c.hoh)return null;const cands=[];
      c.alliances.forEach(x=>{if(!x.members.some(m=>m.id===c.hoh.id))return;x.members.filter(m=>c.hohNoms.some(n=>n.id===m.id)&&c.noms.some(n=>n.id===m.id)&&inPeople(m)).forEach(m=>cands.push({x,m}));});
      if(!cands.length)return null;const k=pick(cands);P.A=k.m;P.B=c.hoh;P.alliance=k.x.a;
    }
    else if(pm==='alliance'){
      let pool=c.alliances.filter(x=>x.members.filter(inPeople).length>=(sc.size?sc.size[0]:3));
      if(sc.hohAlliance)pool=pool.filter(x=>x.members.some(m=>m.id===c.hoh?.id));
      const al=pool.length?wpick(pool,x=>(1+x.members.length)/(1+(U.alliance[x.a.id]||0))):null;if(!al)return null;
      let mem=al.members.filter(inPeople);
      const want=sc.size?sc.size[0]+Math.floor(Math.random()*(sc.size[1]-sc.size[0]+1)):(chance(.5)?3:4);
      const take=Math.min(mem.length,want);
      if(sc.hohAlliance){const rest=shuffle(mem.filter(m=>m.id!==c.hoh.id)).slice(0,take-1);mem=[c.hoh,...rest];}
      else mem=shuffle(mem).sort((a,b)=>W2(b)-W2(a)).slice(0,take);
      mem.forEach((m,i)=>{P[ROLES[i]]=m;});P.list=mem;P.alliance=al.a;
    }
    else if(pm==='group'){
      let pool=people;if(sc.pp)pool=c.povPlayers.filter(inPeople);
      if(sc.needToad){
        const tv=c.toads.filter(inPeople);if(!tv.length)return null;P.A=wpick(tv,W2);
        const rest=shuffle(people.filter(p=>p.id!==P.A.id)).slice(0,2);P.B=rest[0];P.C=rest[1];if(!P.B||!P.C)return null;
      }else{
        if(pool.length<3)return null;
        const n=Math.min(pool.length,3+(chance(.35)?1:0)+(chance(.15)?1:0));
        const grp=[wpick(pool,W2)];
        while(grp.length<n){
          const rest=pool.filter(p=>!grp.some(g=>g.id===p.id));
          grp.push(wpick(rest,p=>W2(p)*(sc.groupTense?(grp.some(g=>ft(g,p)==='tense')?4:.7):(grp.every(g=>ft(g,p)!=='tense')?2:.3))*(FRIENDLY_KINDS.has(sc.kind)&&grp.some(g=>peekBond(U,g,p).tension>=1.5)?.1:1)));
        }
        if(sc.groupTense&&!grp.some((a,i)=>grp.some((b,j)=>j>i&&ft(a,b)==='tense')))return null;
        [P.A,P.B,P.C,P.D]=grp;
      }
    }
    else if(pm==='crowd'){
      // Bigger gatherings: 3 up to a dozen people, depending on the scene.
      const [mn,mx]=sc.size;
      if(people.length<mn)return null;
      // Aim for the group size this slot was drawn for, as far as the scene's own range allows.
      const k=c._cls,lo=k?Math.max(mn,k[2]):mn,hi=k?Math.min(mx,k[3]):mx;
      const rlo=lo<=hi?lo:mn,rhi=lo<=hi?hi:mx;
      const N=Math.min(people.length,rlo+Math.floor(Math.random()*(rhi-rlo+1)));
      let anchor=null;
      if(sc.anchor==='hoh')anchor=c.hoh&&byId(c.hoh.id);
      else if(sc.anchor==='nom')anchor=wpick(c.noms.filter(inPeople),W2);
      else if(sc.anchor==='pov')anchor=c.pov&&byId(c.pov.id);
      else if(sc.anchor==='bday')anchor=people.find(p=>bioFor(s,p).bdayWeek===c.week);
      else if(sc.anchor==='flirtX'){
        // Friends teasing someone about a real, existing spark: only pairs the simulator already has chemistry for.
        const fp=[];people.forEach(a=>people.forEach(b=>{if(a.id<b.id){const f=Math.max(flirtScore(s,a,b),romanceBoost(s,a,b)?75:0);if(f>=55&&peekBond(U,a,b).tension<1.5)fp.push([a,b,f]);}}));
        if(!fp.length)return null;const pr=wpick(fp,x=>(W2(x[0])+W2(x[1]))*x[2]);
        [anchor,P.X]=chance(.5)?[pr[0],pr[1]]:[pr[1],pr[0]];
      }
      else if(sc.anchor==='threat'){const ps=people.slice().sort((a,b)=>threatOf(b)-threatOf(a)).slice(0,4);anchor=wpick(ps,W2);}
      else anchor=wpick(people,W2);
      if(!anchor)return null;
      let grp=[anchor];
      if(sc.groupTense){
        const tp=[];people.forEach(a=>people.forEach(b=>{if(a.id<b.id&&(ft(a,b)==='tense'||peekBond(U,a,b).tension>=1.5))tp.push([a,b]);}));
        if(!tp.length)return null;
        const pr=pick(tp);grp=chance(.5)?[pr[0],pr[1]]:[pr[1],pr[0]];
      }
      while(grp.length<N){
        const rest=people.filter(p=>!grp.some(g=>g.id===p.id)&&!(P.X&&p.id===P.X.id));
        if(!rest.length)break;
        grp.push(wpick(rest,p=>{
          let w=W2(p);
          const bad=grp.some(g=>ft(g,p)==='tense'||peekBond(U,g,p).tension>=2);
          if(sc.cluster)w*=(1+Math.max(0,socialScore(s,grp[0],p))/22)**2*(grp.every(g=>ft(g,p)!=='tense')?1.4:.2);
          if(sc.groupTense)return w*(bad?3:1);
          if(FRIENDLY_KINDS.has(sc.kind)&&bad)w*=.12;
          return w;
        }));
      }
      if(grp.length<mn)return null;
      grp.slice(0,ROLES.length).forEach((m,i)=>{P[ROLES[i]]=m;});P.list=grp;
    }
    else if(pm==='deep'){
      // Personal conversations that go one step deeper each time a pair talks (feed memory).
      const lvl=sc.lvl||0,pairs=[];
      people.forEach(a=>people.forEach(b=>{
        if(a.id>=b.id)return;
        const bd=peekBond(U,a,b),t=ft(a,b);
        if(t==='tense'||bd.tension>=1.5||bd.depth<lvl)return;
        const fr=((rel(s,a,b).friendship||50)+(rel(s,b,a).friendship||50))/2;
        if(lvl===0&&(t==='close'||bd.depth>=1))return;
        if(lvl===1&&!(fr>=38||bd.n>=1))return;
        if(lvl===2&&!(t==='close'||(bd.n>=3&&fr>=45)))return;
        if(lvl>=3&&!(t==='close'||(bd.n>=5&&fr>=55)))return;
        pairs.push([a,b,bd]);
      }));
      if(!pairs.length)return null;
      const pr=wpick(pairs,x=>W2(x[0])*W2(x[1])*(x[2].depth===lvl?3:(x[2].depth===lvl+1?.4:.12))/(1+1.2*(U.pairs[pairKey(x[0],x[1])]||0))*(lvl===0?1/(1+x[2].n*.3):1));
      [P.A,P.B]=chance(.5)?[pr[0],pr[1]]:[pr[1],pr[0]];
    }
    else if(pm==='thread'){
      const ths=openThreads(U,c,sc.threadType).filter(t=>byId(t.a)&&byId(t.b)&&(!t.x||byId(t.x)));
      if(!ths.length)return null;
      const th=wpick(ths,t=>1+(c._abs-t.abs)/1440);
      P.A=byId(th.a);P.B=byId(th.b);if(th.x)P.X=byId(th.x);P._thread=th;
      if(sc.third){
        const cand=people.filter(p=>p.id!==P.A.id&&p.id!==P.B.id&&(!P.X||p.id!==P.X.id)&&ft(P.A,p)!=='tense'&&peekBond(U,P.A,p).tension<1.2);
        const t=wpick(cand,p=>W2(p)*(1+Math.max(0,socialScore(s,P.A,p))/25)**2);if(!t)return null;P.C=t;
      }
    }
    else if(pm==='grown'||pm==='fell'){
      const pairs=[];
      Object.keys(U.bond).forEach(k=>{const bd=U.bond[k];const [i1,i2]=k.split('|');const a=byId(i1),b=byId(i2);if(!a||!b)return;
        if(pm==='grown'&&bd.grew&&!bd.grewShown&&bd.tension<1)pairs.push([a,b,bd]);
        if(pm==='fell'&&bd.fell&&!bd.fellShown&&bd.depth>=1&&bd.n>=3)pairs.push([a,b,bd]);});
      if(!pairs.length)return null;
      const pr=pick(pairs);[P.A,P.B]=chance(.5)?[pr[0],pr[1]]:[pr[1],pr[0]];
    }
    else if(pm==='tension'){
      const pairs=[];
      Object.keys(U.bond).forEach(k=>{const bd=U.bond[k];if(bd.tension<(sc.minTension||1.2))return;const [i1,i2]=k.split('|');const a=byId(i1),b=byId(i2);if(a&&b)pairs.push([a,b,bd]);});
      if(!pairs.length)return null;
      const pr=wpick(pairs,x=>W2(x[0])*W2(x[1])*(1+x[2].tension));
      [P.A,P.B]=chance(.5)?[pr[0],pr[1]]:[pr[1],pr[0]];
      if(sc.third){
        const cand=people.filter(p=>p.id!==P.A.id&&p.id!==P.B.id&&ft(P.A,p)!=='tense'&&peekBond(U,P.A,p).tension<1.2);
        const t=wpick(cand,p=>W2(p)*(1+Math.max(0,socialScore(s,P.A,p))/25)**2);if(!t)return null;P.C=t;
      }
    }
    else if(pm==='flirt'){
      const pairs=[];
      const fmin=sc.flirtMin||0,fmax=sc.flirtMax==null?99:sc.flirtMax;
      people.forEach((a,i)=>people.forEach((b,j)=>{if(j>i){
        const f=Math.max(flirtScore(s,a,b),romanceBoost(s,a,b)?75:0);if(f<55)return;
        const bd=peekBond(U,a,b);if(bd.flirt<fmin||bd.flirt>fmax||bd.tension>=1.5)return;
        if(sc.needDepth&&bd.depth<sc.needDepth)return;
        pairs.push([a,b,f]);}}));
      if(!pairs.length)return null;
      const pr=wpick(pairs,x=>(W2(x[0])+W2(x[1]))*(x[2]/50)/(1+(U.pairs[pairKey(x[0],x[1])]||0)));
      [P.A,P.B]=chance(.5)?[pr[0],pr[1]]:[pr[1],pr[0]];
    }
    else{
      const tones=modeTone(pm);const pairs=[];
      people.forEach(a=>people.forEach(b=>{if(a.id!==b.id){if(sc.pairInterest&&!personaFor(s,a).interests.length)return;if(!tones||tones.includes(ft(a,b)))pairs.push([a,b]);}}));
      if(!pairs.length)return null;
      const pr=wpick(pairs,x=>W2(x[0])*W2(x[1])/(1+1.2*(U.pairs[pairKey(x[0],x[1])]||0))*(pm==='close'?1+Math.max(0,socialScore(s,x[0],x[1]))/40:1)*tw(x[0],x[1]));
      P.A=pr[0];P.B=pr[1];
    }
    if(!P.A)return null;
    if(pm!=='solo'&&pm!=='group'&&pm!=='alliance'&&pm!=='crowd'&&!P.B)return null;
    if(sc.x&&!P.X){
      const used=ROLES.map(r=>P[r]).filter(Boolean);
      const rest=people.filter(p=>!used.some(q=>q.id===p.id)&&!(P.list||[]).some(q=>q.id===p.id));
      if(!rest.length)return null;
      if(sc.x==='threat'){
        const top=rest.slice().sort((a,b)=>threatOf(b)-threatOf(a)).slice(0,4);
        P.X=wpick(top,W2);const top2=top.filter(p=>p.id!==P.X.id);if(sc.y)P.Y=pick(top2.length?top2:rest.filter(p=>p.id!==P.X.id));
        if(sc.y&&!P.Y)return null;
      }else{
        const sorted=rest.slice().sort((a,b)=>socialScore(s,P.A,a)-socialScore(s,P.A,b));
        P.X=sc.x==='liked'?pick(sorted.slice(-3)):pick(sorted.slice(0,3));
        if(sc.y){const o=rest.filter(p=>p.id!==P.X.id);P.Y=pick(o);if(!P.Y)return null;}
      }
    }
    if(!P.list)P.list=ROLES.map(r=>P[r]).filter(Boolean);
    return P;
  }
  function extraTokens(c,sc,P){
    // Guard rails: never let a scene contradict who is actually in it.
    if(sc.id.indexOf('vote-intent')===0){const v=c.voteOf(P.A.id);if(!v||v.id===P.B.id||c.hoh?.id===P.A.id||c.noms.some(n=>n.id===P.A.id))return null;return {vt:nick(v)};}
    if(sc.id.indexOf('campaign-vote')===0&&c.hoh&&P.B.id===c.hoh.id)return null;
    return {};
  }

  /* ---------- everyone else in the room ---------- */
  // People who are present but not the main voices react the way people do in a crowd.
  const CHORUS={
    light:['Ha! Stop, I can\'t breathe.','Oh my god.','Wait, what happened? I missed it.','Okay, that\'s actually hilarious.','Do it again.','I love this house right now.','I knew it.','That\'s so true, though.','No way. No way.','You\'re ridiculous.','Honestly, same.','Okay, I\'m in. Deal me in.','Somebody write that down.','This is the best part of my day.','Can I join? I\'m so bored.','I\'m dead. I\'m actually dead.'],
    drama:['Okay, let\'s all calm down.','Can we not do this out here?','Wow.','I\'m just going to sit here quietly.','That\'s not what I heard.','Everybody can hear you two.','Hold on. Hold on. Let them talk.','I\'m not getting involved in this.','This is so uncomfortable.','Somebody say something helpful.'],
    strategy:['That makes sense.','I\'m not sure about that.','Hold on, say that again.','Okay, but who\'s actually in?','I\'m with you.','I\'d need to think about it.','That\'s risky.','I trust that.','What if it goes wrong?','Fair point.']
  };
  function chorusInsert(out,extras,kind,used){
    const bank=CHORUS[kind==='drama'?'drama':(kind==='strategy'||kind==='alliance')?'strategy':'light'];
    const taken=new Set();
    shuffle(extras).forEach(p=>{
      const pool=bank.filter(t=>!taken.has(t)).sort((x,y)=>((used[x]||0)-(used[y]||0))||(Math.random()-.5));
      const t=pool[0];if(!t)return;taken.add(t);used[t]=(used[t]||0)+1;
      const at=Math.min(out.length,2+Math.floor(Math.random()*Math.max(1,out.length-2)));
      out.splice(at,0,{speaker:nick(p),speakerId:p.id,text:t,who:p});
    });
  }
  function audienceFor(c,P,sc,n,U){
    const ex=excludedIds(c,sc);
    const here=new Set([P.A,P.B].filter(Boolean).map(p=>p.id));
    const cand=c.active.filter(p=>!here.has(p.id)&&!ex.has(p.id));
    const picked=[];
    for(let i=0;i<n&&cand.length;i++){
      const pk=wpick(cand.filter(p=>!picked.includes(p)),p=>{
        let w=weightOf(p,U)*(1+Math.max(0,socialScore(c.s,P.A,p)+socialScore(c.s,P.B,p))/60);
        if(peekBond(U,P.A,p).tension>=1.5||peekBond(U,P.B,p).tension>=1.5||ftone(U,P.A,p)==='tense'||ftone(U,P.B,p)==='tense')w*=.12;
        return w;
      });
      if(pk)picked.push(pk);
    }
    return picked;
  }

  /* ---------- turning a scene script into lines ---------- */
  function expandLines(c,sc,P,tok,used){
    const raw=typeof sc.lines==='function'?sc.lines(c,P,P.B?ftone(c._U,P.A,P.B):'neutral'):sc.lines;
    const built=raw.map(([role,str])=>({role,alts:str.split(' // ').map(a=>fill(a,tok))}));
    const maxV=Math.max(1,...built.map(b=>b.alts.length));
    // Variants are written as matching sets, so one variant number is used for the whole scene
    // (this keeps every reply answering the line before it). The least-used set is preferred.
    let vi=0,bestScore=Infinity;
    for(const v of shuffle([...Array(maxV).keys()])){
      const sc2=built.reduce((n,b)=>n+(used[b.alts[v]||b.alts[0]]||0),0);
      if(sc2<bestScore){bestScore=sc2;vi=v;}
    }
    const list=P.list||[];
    const explicit=built.filter(b=>b.role!=='*').reduce((m,b)=>Math.max(m,ROLES.indexOf(b.role)+1),0);
    const extras=list.slice(explicit);let ei=0;
    const out=[];
    built.forEach(b=>{
      let who=null;
      if(b.role==='*'){if(!extras.length)return;who=extras[ei%extras.length];ei++;}
      else who=P[b.role];
      if(!who)return;
      let text=b.alts[vi]!=null?b.alts[vi]:b.alts[0];
      if(text==null)text=b.alts.find(a=>a!=null);
      if(text==null)return;
      used[text]=(used[text]||0)+1;
      out.push({speaker:nick(who),speakerId:who.id,text,who});
    });
    // Anyone in the room who has not spoken yet gets a reaction, so a crowd of ten really is ten voices.
    if(extras.length){const spoke=new Set(out.map(l=>l.speakerId));const quiet=extras.filter(p=>!spoke.has(p.id));if(quiet.length)chorusInsert(out,quiet,sc.kind,used);}
    return out;
  }
  const TRANS={
    strategy:['Can I ask you something about the game?','Okay, real question. Where is your head at this week?','Switching gears, but what are you hearing today?','I hate to ruin a nice moment with game talk, but I need your read on something.'],
    emotional:['Can I tell you something that has nothing to do with the game?','Random, but I\'ve been thinking about this for days.','Okay, you got a minute? A real one?'],
    drama:['Okay, I\'ve been trying not to bring this up.','There\'s something I need to say and it\'s going to be awkward.'],
    gossip:['Totally different subject, but can I vent for a second?','Okay, since we\'re being honest in here.'],
    social:['Okay, enough of that. Please talk about something normal.','Can we talk about literally anything else for a minute?'],
    fun:['Okay, enough of that. Help me think of something fun to do.','Please, I need to laugh about something.']
  };
  const CHAIN_PAIRS=new Set(['any','close','neutral','frenemy']);
  const FIRST_MODES=new Set(['any','close','neutral','frenemy','nomvoter','nomfriend','hoh','hohsafe']);
  const CHAIN_KINDS=new Set(['social','fun','gossip','strategy','emotional','drama']);
  function chainOK(c,s2,a,b,U){
    if(s2.chain===false||!CHAIN_KINDS.has(s2.kind)||!CHAIN_PAIRS.has(s2.pair))return false;
    if(s2.loc.length<2||s2.loc.some(l=>/HOH Room|Diary|Gym/.test(l)))return false;
    if(!ready(c,s2))return false;
    if(c._W&&c._W.dayUsed&&c._W.dayUsed[s2.id])return false;
    if(c._W&&(c._W.used[s2.id]||0)>=2)return false;
    const ex=excludedIds(c,s2);if(ex.has(a.id)||ex.has(b.id))return false;
    const t=ftone(U,a,b);
    if(s2.pair==='close'&&t!=='close')return false;
    if(s2.pair==='frenemy'&&!(t==='frenemy'||t==='tense'))return false;
    if(s2.pair==='neutral'&&!(t==='neutral'||t==='frenemy'))return false;
    if(FRIENDLY_KINDS.has(s2.kind)&&peekBond(U,a,b).tension>=1.5)return false;
    if(s2.pairInterest)return false;
    return true;
  }
  function runScene(c,sc,P,extra,opts){
    const U=c._U;
    const tok=Object.assign(sceneTokens(c,P),extra||{});
    if(sc.pairInterest){tok.interest=pick(personaFor(c.s,P.A).interests);}
    const tp=topicsFrom(c.s);if(tp.length)tok.topic=pick(tp);
    const used=U?U.alt:{};
    if(sc.hlOnly){
      // Highlight-only scenes have no scripted lines; the recap text is written from who is in the room.
      return {lines:[],loc:pick(sc.loc),tok,chained:[],chainedInfo:[]};
    }
    let out=expandLines(c,sc,P,tok,used);
    const chained=[],chainedInfo=[];
    const small=!P.list||P.list.length===2;
    if(small&&P.B&&!P.C&&FIRST_MODES.has(sc.pair)&&CHAIN_KINDS.has(sc.kind)&&(!opts||opts.chain!==false)){
      // Real conversations wander: a second (sometimes third) topic between the same two people.
      let want=chance(.85)?(chance(.5)?(chance(.3)?3:2):1):0,guard=0,last=sc;
      while(want>0&&guard++<4){
        const cands=SCENES.filter(s2=>HL[s2.family]&&HL[s2.family].tails&&s2.family!==last.family&&!chained.some(x=>x.family===s2.family)&&chainOK(c,s2,P.A,P.B,U));
        if(!cands.length)break;
        const s2=wpick(cands,x=>1/(1+(U.scene[x.id]||0)*.6)*(x.kind!==last.kind?1.6:.7));
        const [a2,b2]=chance(.5)?[P.A,P.B]:[P.B,P.A];
        const P2={A:a2,B:b2,list:[a2,b2]};
        if(s2.x){
          const rest=c.active.filter(p=>p.id!==a2.id&&p.id!==b2.id&&!excludedIds(c,s2).has(p.id));
          if(!rest.length){guard++;continue;}
          const sorted=rest.slice().sort((a,b)=>socialScore(c.s,a2,a)-socialScore(c.s,a2,b));
          P2.X=s2.x==='liked'?pick(sorted.slice(-3)):pick(sorted.slice(0,3));
          if(s2.y)P2.Y=pick(rest.filter(p=>p.id!==P2.X.id));
        }
        const ex2=extraTokens(c,s2,P2);if(!ex2){guard++;continue;}
        const tok2=Object.assign(sceneTokens(c,P2),ex2);const tp2=topicsFrom(c.s);if(tp2.length)tok2.topic=pick(tp2);
        const seg=expandLines(c,s2,P2,tok2,used);
        if(seg.length<4){guard++;continue;}
        // A bridge line makes the change of subject sound like a person, not a list.
        const bridge=pick(TRANS[s2.kind]||TRANS.social);
        if(bridge&&seg[0])seg.unshift({speaker:seg[0].speaker,speakerId:seg[0].speakerId,text:bridge,who:seg[0].who});
        out=out.concat(seg);chained.push(s2);chainedInfo.push({sc:s2,P:P2,tok:tok2});last=s2;want--;
        if(out.length>=34)break;
      }
    }
    let aud=0;
    const pubKinds=new Set(['social','fun']);
    const allPublic=[sc,...chained].every(x=>pubKinds.has(x.kind)||(x.kind==='drama'&&x.pair!=='tense'&&chance(.5)));
    if(small&&P.B&&!P.C&&sc.pair!=='solo'&&!sc.noAudience&&allPublic&&sc.loc.every(l=>!/HOH Room|Diary|Bathroom|Storage/.test(l))&&chance(sc.kind==='drama'?.25:.42)){
      const n=wpick([1,2,3,4,5],k=>[.28,.27,.22,.15,.08][k-1]);
      const people=audienceFor(c,P,sc,n,U);
      if(people.length){chorusInsert(out,people,sc.kind==='drama'?'drama':'fun',used);aud=people.length;}
    }
    if(P.B&&small&&!aud&&!chained.length&&!P.C&&OPEN_OK.has(sc.kind)&&sc.pair!=='solo'&&!sc.noOpen){
      const rot=bank=>{const b=bank.slice().sort((x,y)=>((used[x[0][1]]||0)-(used[y[0][1]]||0))||(Math.random()-.5))[0];used[b[0][1]]=(used[b[0][1]]||0)+1;return b;};
      const pre=chance(.22)?rot(OPENERS):null;
      if(pre&&!/^Hey[,.]/.test(out[0]?.text||''))out.unshift(...pre.map(([r,t])=>({speaker:nick(P[r]),speakerId:P[r].id,text:t,who:P[r]})));
    }
    if(P.B&&small&&!aud&&!P.C&&OPEN_OK.has(sc.kind)&&sc.pair!=='solo'&&!sc.noOpen&&chance(.18)){
      const rot=bank=>{const b=bank.slice().sort((x,y)=>((used[x[0][1]]||0)-(used[y[0][1]]||0))||(Math.random()-.5))[0];used[b[0][1]]=(used[b[0][1]]||0)+1;return b;};
      out.push(...rot(CLOSERS).map(([r,t])=>({speaker:nick(P[r]),speakerId:P[r].id,text:t,who:P[r]})));
    }
    // Run text through each speaker's personality (once per line).
    out=out.map((l,i)=>Object.assign({},l,{text:flavor(c.s,l.who,l.text,i,sc.kind)}));
    const minLines=sc.minLines||(sc.pair==='solo'?2:5);
    if(out.length<minLines)return null;
    // Only people who actually speak are listed as being in the scene.
    const seen=new Set(),speakers=[];out.forEach(l=>{if(!seen.has(l.speakerId)){seen.add(l.speakerId);speakers.push(l.who);}});
    P.list=speakers;
    return {lines:out.map(({speaker,speakerId,text})=>({speaker,speakerId,text})),loc:pick(sc.loc),tok,chained,chainedInfo};
  }
  function trimRepeats(lines){
    const seen=new Set();return lines.filter(l=>{const k=l.speakerId+'|'+l.text;if(seen.has(k))return false;seen.add(k);return true;});
  }

  /* =====================================================================
     HIGHLIGHTS — every scene is reported the way a live-feed recap reports it:
     a timestamped summary of who was there, what they discussed, what each one
     wanted and what came of it. The scene engine above decides who, where, when
     and what the house is allowed to know; this layer writes it up.
     ===================================================================== */
  const HL={};
  const H=(fam,slots,tails)=>{HL[fam]={slots,tails:tails||null};};

  // Third-person versions of the seeded backstory pools. Index-for-index with POOLS in p2.js,
  // so a person's family, fears and stories stay consistent everywhere.
  const POOLS3={
    sib:['a younger brother','a cousin who is basically a brother','an older sister','a younger sister','a twin','an older brother','a youngest sister','an older brother'],
    kid:['built forts in the backyard until it got dark','put on full shows for the family','memorized every song on the radio','collected rocks and gave them names','played pretend sports in the driveway','was obsessed with baking','took apart every remote control in the house','climbed everything they were told not to climb'],
    fear:['being forgotten','letting family down','ending up alone','being average','disappointing the people who believed in them','being the reason a team loses','looking back and wishing they had tried harder','heights'],
    dream:['open a place of their own someday','take their mom on a real vacation','buy their parents a house','write a book','travel for a full year without a plan','start a business with a best friend','finally learn to swim properly','be the person their little cousins brag about'],
    embar:['walked into the wrong classroom and stayed for a week','called a teacher "mom" in front of the whole class','fell off the stage at a recital','waved at a stranger three separate times, convinced the stranger was waving back','sent a text about a boss to that boss','got locked out of the house in a towel','laughed so hard at a funeral that a walk outside was needed','introduced themselves to the same person four times in one night'],
    regret:['letting a good friendship fade','being too proud to say sorry','not taking a chance when there was one','not calling home more','giving up on something they were good at','trusting the wrong person with something big'],
    love:['a last relationship that ended because the two wanted different things','being burned by someone trusted completely','never having had a serious relationship and being picky about it','an ex who still texts every birthday','falling too fast and then being surprised when it hurts','being the friend people tell their problems to and never the one they pick'],
    talent:['can wiggle their ears independently','can solve a Rubik\'s cube in under two minutes','does a scary-good news-anchor impression','can fall asleep anywhere in ninety seconds','can name every state capital in order','can burp the first line of the alphabet'],
    peeve:['people who chew with their mouth open','wet towels on the bed','people who talk during movies','anyone who says "no offense" right before being offensive','slow walkers in a hallway','a sink full of dishes'],
    comfort:['boxed mac and cheese','a grandmother\'s soup','a greasy breakfast sandwich','cold pizza at midnight','plain buttered noodles','anything with melted cheese'],
    proud:['being the first in the family to go this far from home','how hard they have worked to get here','never quitting when it got ugly','how far they have come on their own','showing up for friends']
  };
  function bio3For(s,p){
    let cache=BIOS3.get(s);if(!cache){cache={};BIOS3.set(s,cache);}
    if(cache[p.id])return cache[p.id];
    const salt=s.season?.name||'';
    const b1=bioFor(s,p);
    const idx=(f,n)=>hashStr(`${p.id}|${f}|${salt}`)%n;
    const b={famrole:b1.famrole,sib:b1.sib==='my family'?'family':POOLS3.sib[idx('fam',POOLS3.sib.length)],house:b1.house};
    const g=gKey(p),hisW=g==='m'?'his':g==='f'?'her':'their',himW=g==='m'?'him':g==='f'?'her':'them';
    Object.keys(POOLS3).forEach(k=>{if(k!=='sib')b[k]=POOLS3[k][idx(k,POOLS3[k].length)].replace(/\btheir\b/g,hisW).replace(/\bthem\b/g,himW).replace(/\bthemselves\b/g,g==='m'?'himself':g==='f'?'herself':'themselves');});
    return cache[p.id]=b;
  }
  const BIOS3=new WeakMap();

  const LOC_PHRASE={'Kitchen':['in the kitchen','the kitchen'],'Bedroom':['in the bedroom','the bedroom'],'Bathroom':['in the bathroom','the bathroom'],'Living Room':['in the living room','the living room'],
    'Backyard — Patio':['on the patio','the patio'],'Backyard — Pool':['by the pool','the pool'],'Backyard — Lounge chairs':['on the backyard lounge chairs','the lounge chairs'],'Backyard — Hammock':['in the backyard hammock','the hammock'],
    'Backyard — Hot Tub':['in the hot tub','the hot tub'],'Gym':['in the gym','the gym'],'HOH Room':['in the HOH room','the HOH room'],'Storage Room':['in the storage room','the storage room']};
  const locIn=l=>(LOC_PHRASE[l]||['in the '+String(l||'house').replace(/^Backyard — /,'').toLowerCase()])[0];
  const locThe=l=>(LOC_PHRASE[l]||[0,'the '+String(l||'house').replace(/^Backyard — /,'').toLowerCase()])[1];

  const gKey=p=>{const g=String(p?.gender||'').toLowerCase();return g==='male'?'m':g==='female'?'f':null;};
  // Pronoun tokens fall back to the name when the cast doesn't specify a gender, so no sentence ever guesses.
  function pronTokens(t,role,p){
    const n=nick(p),g=gKey(p),cap=x=>x.charAt(0).toUpperCase()+x.slice(1);
    const he=g==='m'?'he':g==='f'?'she':n,his=g==='m'?'his':g==='f'?'her':n+'\'s',him=g==='m'?'him':g==='f'?'her':n;
    t[role+'.he']=he;t[role+'.He']=cap(he);t[role+'.his']=his;t[role+'.His']=cap(his);t[role+'.him']=him;
  }
  const HL_GENERIC={
    social:[['{names} spend a stretch of the day {loc}, trading stories and jokes about life before the game.']],
    fun:[['{names} spend some downtime {loc}, goofing around and laughing about the week.']],
    emotional:[['{A} and {B} have a quiet, heartfelt talk {loc} about how they are holding up in the house.']],
    personal:[['{A} and {B} trade stories about their lives outside the house {loc}.']],
    drama:[['{A} and {B} have a tense exchange {loc}, and neither one lets the issue drop.']],
    gossip:[['{A} and {B} gossip {loc} about what the rest of the house has been up to.']],
    strategy:[['{A} and {B} talk game {loc}, weighing where the votes sit this week.']],
    alliance:[['{names} check in with each other {loc} about where the group stands.']],
    flirt:[['{A} and {B} flirt {loc}, and the teasing goes on for a while.']],
    react:[['{names} talk through what just happened in the house.']],
    cam:[['{A} talks to the cameras about the week.']]
  };

  function pronTokensOf(p){const o={};pronTokens(o,'Z',p);return {he:o['Z.he'],his:o['Z.his'],him:o['Z.him']};}
  function hlTokens(c,sc,P,tok0,loc){
    const t=Object.assign({},tok0||{});
    ROLES.forEach(r=>{
      if(!P[r])return;
      const b=bio3For(c.s,P[r]);
      BIO_KEYS.forEach(k=>{t[r+'.'+k]=b[k];});
      pronTokens(t,r,P[r]);
    });
    if(P.X)pronTokens(t,'X',P.X);
    if(P.Y)pronTokens(t,'Y',P.Y);
    const list=(P.list&&P.list.length?P.list:ROLES.map(r=>P[r]).filter(Boolean));
    const nicks=list.map(nick);
    t.names=joinNames(nicks);
    t.count=String(list.length);
    t.countw=({2:'two',3:'three',4:'four',5:'five',6:'six',7:'seven',8:'eight',9:'nine',10:'ten',11:'eleven',12:'twelve',13:'thirteen'})[list.length]||String(list.length);
    const rest=list.filter(p=>!(P.A&&p.id===P.A.id));
    if(rest.length)t.rest=joinNames(rest.map(nick));
    const oth=list.filter(p=>!(P.A&&p.id===P.A.id)&&!(P.B&&p.id===P.B.id));
    if(oth.length)t.others=joinNames(oth.map(nick));
    if(oth.length)t.othersn=String(oth.length);
    if(loc){t.loc=locIn(loc);t.place=locThe(loc);}
    // what the house can see of this week's vote, and how a voter's stance squares with how they actually vote
    const evv=(c.W.evict&&c.W.evict.votes)||[];
    if(c.hasEviction&&evv.length&&c.noms.length>=2){const gid=c.W.evict.evictedId;const g=evv.filter(v=>v.targetId===gid).length;t.vgoer=String(g);t.vstay=String(evv.length-g);t.tally=g+'-'+(evv.length-g);}
    if(P.A&&P.B&&c.voteOf){const v=c.voteOf(P.B.id);if(v&&c.hasEviction){t.pledge=v.id===P.A.id?`${nick(P.B)} stays noncommittal and never actually promises ${nick(P.A)} a vote`:`${nick(P.B)} tells ${nick(P.A)} ${pronTokensOf(P.B).he} is leaning toward keeping ${nick(P.A)}`;}}
    if(c.hexHolder&&c.hexKnown)t.hexh=nick(c.hexHolder);
    if(c.tempEnts&&c.tempEnts.length)t.tempn=String(c.tempEnts.length);
    if(c.tempNon&&c.tempNon.length)t.tempnon=joinNames(c.tempNon.map(nick));
    // small pools of everyday detail so the same kind of moment never reads the same way twice
    t.gripe=pick(['leaving dishes in the sink for everyone else','talking over people at dinner','never committing to a side in any conversation','spending suspiciously more time with the HOH than anyone else','telling the whole house how well the game is going','expecting everyone else to pick up the slack','disappearing whenever it is time to cook or clean','saying one thing to one person and something different to the next','going quiet whenever the group talks strategy','claiming the best spot by the pool every single day']);
    {const xn=P.X?nick(P.X):'that person';t.gripe2=pick(['a conversation that stopped the moment '+xn+' walked in','a story that has changed three times since Monday','how many private chats '+xn+' seems to be having','how quickly '+xn+' brought up the vote without being asked','how often '+xn+' brings up what '+xn+' would do with the money']);}
    t.food=pick(['scrambled eggs and toast','a big pot of pasta','grilled cheese sandwiches','chicken and rice','a pan of nachos','pancakes','tacos with whatever is left in the pantry','a giant salad nobody asked for']);
    t.game=pick(['cards','charades','a trivia game','a board game','dominoes','a round of poker for dishes duty']);
    t.drink=pick(['coffee','iced tea','a pot of tea','instant hot chocolate']);
    t.wish=pick(['a cheeseburger','a real bed','a hot shower with water pressure','a phone with all their messages','their own pillow','a night out with friends']);
    return t;
  }

  // Picks one alternative per slot, preferring ones this feed has not used yet. Alternatives whose
  // tokens are not available in this situation are simply not eligible.
  function chooseOpt(alts,tok,U){
    const ok=[];
    alts.forEach(a=>{const f=fill(a,tok);if(f!=null)ok.push([a,f]);});
    if(!ok.length)return null;
    const used=U.hl||(U.hl={});
    let best=Infinity;ok.forEach(([a])=>{best=Math.min(best,used[a]||0);});
    const pool=ok.filter(([a])=>(used[a]||0)===best);
    const [a,f]=pick(pool);used[a]=(used[a]||0)+1;
    return f;
  }
  const ensureStop=t=>/[.!?"”]$/.test(t)?t:t+'.';
  const TAIL_LEAD=['Later in the conversation, ','Before they part, ','As the talk wanders, ','Eventually the subject changes, and ','Then, ','Afterward, '];
  const AUD_LINES=[['{aud} wander over and join in before the group breaks up.','{aud} wanders over and joins in before it breaks up.'],['{aud} drift in partway through and add their own two cents.','{aud} drifts in partway through and adds an opinion.'],['{aud} are within earshot for most of it and chime in now and then.','{aud} is within earshot for most of it and chimes in now and then.'],['The conversation widens when {aud} sit down and weigh in.','The conversation widens when {aud} sits down and weighs in.'],['{aud} get pulled into the talk before it ends.','{aud} gets pulled into the talk before it ends.'],['{aud} join in toward the end and push the conversation in a different direction.','{aud} joins in toward the end and pushes the conversation in a different direction.']];
  // Real conversations rarely stay at exactly two people: bystanders who get along with both are drawn in.
  const WIDEN={strategy:.7,gossip:.62,drama:.5,social:.72,fun:.72,react:.58,personal:.1,emotional:.08,alliance:0,flirt:0,cam:0};
  function widen(c,hit){
    const {sc,P}=hit;
    if(sc.hlOnly||sc.noAudience||sc.pair==='solo'||P.C||!P.B||(P.list&&P.list.length!==2))return;
    if((hit.r.chainedInfo||[]).length)return;
    if(!chance(WIDEN[sc.kind]||0))return;
    const cls=drawClass(c,true);const tgt=cls[2]+Math.floor(Math.random()*(cls[3]-cls[2]+1));
    const n=Math.max(1,Math.min(tgt-2,c.count-2));
    const more=audienceFor(c,P,sc,n,c._U);
    if(more.length)hit.P.list=[P.A,P.B,...more];
  }

  function composeHL(c,hit){
    widen(c,hit);
    const {sc,P,r}=hit,U=c._U;
    const tok=hlTokens(c,sc,P,r.tok,r.loc);
    const spec=HL[sc.family]||{slots:HL_GENERIC[sc.kind]||HL_GENERIC.social};
    const parts=[];
    spec.slots.forEach(slot=>{const t=chooseOpt(slot,tok,U);if(t)parts.push(ensureStop(t));});
    if(!parts.length){const g=HL_GENERIC[sc.kind]||HL_GENERIC.social;const t=chooseOpt(g[0],tok,U);if(t)parts.push(ensureStop(t));}
    const usedLead=new Set();
    (r.chainedInfo||[]).forEach(ci=>{
      const sp=HL[ci.sc.family];if(!sp||!sp.tails)return;
      const t2=hlTokens(c,ci.sc,ci.P,ci.tok,r.loc);
      const tl=chooseOpt(sp.tails,t2,U);
      if(tl){const ld=pick(TAIL_LEAD.filter(x=>!usedLead.has(x))||TAIL_LEAD);usedLead.add(ld);parts.push(ensureStop(ld+tl));}
    });
    // Anyone else in the room is part of the report, not a silent extra.
    const small=sc.pair!=='crowd'&&sc.pair!=='group'&&sc.pair!=='alliance'&&sc.pair!=='allynom'&&sc.pair!=='solo';
    if(small&&tok.others&&!P.C&&!(r.chainedInfo||[]).length){
      const sing=tok.othersn==='1';const a=chooseOpt(AUD_LINES.map(x=>x[sing?1:0].replace('{aud}','{others}')),tok,U);if(a)parts.push(a);
    }
    return clean(parts.join(' ')).replace(/\s+([,.;!?])/g,'$1');
  }

  /* ===== highlights: everyday life ===== */
  H('breakfast',[
    ['{A} and {B} are among the first up {loc}, making {drink} and splitting {food} before the rest of the house stirs.','{A} and {B} meet {loc} over {drink} and start comparing notes on who snored and who kept everyone awake.','{A} and {B} put together {food} {loc} and talk about how little either of them slept.'],
    ['They joke about last night, and {A} threatens to make a bigger breakfast for the whole house if anyone else shows up.','{B} says the AC kept blowing on {B.his} bed all night, and {A} swears the walls were shaking from somebody\'s snoring.','The two settle into an easy routine, trading small complaints about the house and who has been hogging the good pans.']
  ],[
    '{A} and {B} plan a bigger breakfast for the whole house, with {A} on eggs and {B} hunting for a clean pan.','{A} and {B} debate what to make for everyone, and {B} makes it clear nobody touches the good cheese.'
  ]);
  H('pool-lounging',[
    ['{A} and {B} stretch out {loc} and enjoy the sun, the first real downtime either of them has had all week.','{A} and {B} lounge {loc} for the afternoon, and {B} warns {A} that {A.he} is already getting pink.'],
    ['They lose track of what day it is and agree it feels like they have been in the house far longer than they have.','They play a round of "first thing you eat when you walk out," and {A} says {A.he} wants {A.his} {A.comfort}, while {B} goes for {B.comfort}.','They talk about how strange it is to feel on vacation and under a microscope at the same time.']
  ],[
    '{A} and {B} play a round of what each would eat first when they leave, and {A} names {A.comfort}.','{A} and {B} agree they need to spend more time just relaxing and less time worrying about the week.'
  ]);
  H('hammock-talk',[
    ['{A} and {B} climb into the hammock {loc} and finally get a quiet minute away from the rest of the house.','{A} and {B} slip away to the hammock {loc} to decompress after a long day.'],
    ['{A} admits this is the first time all day {A.he} has felt able to breathe, and {B} says the pressure is getting to {B.him} too.','{A} tells {B} how tiring it is to be "on" every hour, and {B} says the two of them being able to drop the act around each other means a lot.','They go back and forth about how much of the game they trust and how much is just nerves.'],
    ['By the end, the two agree to keep checking in on each other, however the week goes.','{B} promises to tell {A} anything {B} hears, and the two leave feeling closer than before.']
  ],[
    '{A} and {B} admit they have each been faking being fine, and promise to be straight with each other.','{A} tells {B} how much it has helped to have one person in the house who does not feel like a game move.'
  ]);
  H('gym-workout',[
    ['{A} and {B} work out together {loc}, with {A} pushing for a new personal best and {B} spotting.','{A} and {B} hit the gym {loc} and trade tips on how to stay strong for the next physical competition.'],
    ['Between sets they talk about how the house food is affecting their energy and who they expect to be dangerous in the next challenge.','{B} jokes that {A} is already gloating about the next competition, and {A} shrugs that staying ready is the only thing {A.he} can control.']
  ],[
    '{A} and {B} spot each other through a few sets and compare who looks most prepared for the next competition.','{A} and {B} talk about which competitions favor strength and which favor memory, and whether either of them is secretly dreading a puzzle.'
  ]);
  H('late-snack',[
    ['{A} and {B} are both still awake {loc}, eating cereal and talking quietly while the rest of the house sleeps.','{A} and {B} meet {loc} for a late-night snack, neither one able to switch {A.his} mind off.'],
    ['{A} says {A.he} cannot stop replaying the day, and {B} admits {B.he} has been staring at the ceiling for an hour.','They talk about the people they miss and what they will order first when they get out.']
  ],[
    '{A} and {B} snack on cereal at an absurd hour and compare the weirdest dreams either of them has had in the house.','{A} and {B} raid the pantry for whatever is left and talk about how strange it is to never know what time it is.'
  ]);
  H('missing-home',[
    ['{A} and {B} sit {loc} and talk about what each of them misses most about home.','{A} confides in {B} {loc} that the house has been weighing on {A.him} lately and that {A.he} is homesick.'],
    ['{A} describes {A.house} and says that is the first thing {A.he} thinks about when {A.he} cannot sleep, and {B} shares what {B.he} misses most about {B.house}.','{B} says hearing {A} talk about home makes it easier to feel a little less alone in the house.'],
    ['They end up promising to remind each other why they came in whenever it gets hard.']
  ],[
    '{A} and {B} talk about what they miss most about home, and {A} gets quiet describing {A.house}.','{A} admits the nights are the hardest part and {B} says the same, which leads them to share what they miss.'
  ]);
  H('show-talk',[
    ['{A} and {B} argue {loc} about the best show of all time and who they would pick to be stuck in a house with.','{A} and {B} spend a while {loc} debating TV shows, the worst movies they have seen and what they would binge first when they get out.'],
    ['{B} swears {A} has terrible taste, and {A} shrugs that arguing is the best entertainment the house offers.','They realize they have the same guilty pleasure and promise to watch it together if they both make it out.']
  ],[
    '{A} and {B} argue over which show was ruined by its ending and which one they would sit through again.','{A} and {B} spend a few minutes trading favorite movies and the lines they know by heart.'
  ]);
  H('chores',[
    ['{A} confronts {B} {loc} about the dishes, saying {A.he} has washed the same pan three days in a row.','{A} brings up the chore chart with {B} {loc}, complaining that the work is never split evenly.'],
    ['{B} says {B.he} has been doing more than {A} realizes, and the two trade pointed comments about who actually cleans around here.','The talk stays short of a fight, but neither of them backs down.']
  ],null);
  H('card-game',[
    ['{names} start a game of {game} {loc}, with the loser on the hook for dishes tonight.','{names} gather {loc} for {game}, trading trash talk and bargaining for dish duty.'],
    ['{A} gets caught bluffing early, and {B} calls it out loudly as the group teases {A} for the rest of the hand.','The game turns into a running joke about who cheats, and everyone swears they are not playing for anything but dishes.','The mood stays light, and the conversation drifts from the cards to what everyone misses from home.']
  ]);
  H('pool-group',[
    ['{names} spend the afternoon {loc}, with the group sunbathing, splashing around and teasing each other.','A big group of {countw} — {names} — takes over {place} for a long stretch of swimming and sunbathing.'],
    ['{A} organizes a cannonball contest and {B} declares {A.him} the judge, with the loudest cheers going to whoever lands the biggest splash.','They talk about everything but the game for a while, mostly what they would be doing back home right now.']
  ]);
  H('group-dinner',[
    ['{names} eat dinner together {loc}, with {A} dishing out plates and everyone pitching in with the cleanup.','The whole group of {countw} sits down {loc} for dinner, with {A} in charge of a not-so-fancy pot of {food}.'],
    ['The conversation is mostly jokes and stories from before the show, with a few not-so-subtle glances at whoever has been sitting apart from the group.','{B} says the best part of the day is always this meal, and the rest agree before diving back into their plates.']
  ]);
  H('goofing-around',[
    ['{A} and {B} come up with a silly plan {loc}, and spend a good stretch laughing about it.','{A} talks {B} into a dumb bit {loc}, and the two keep it going for the better part of an hour.'],
    ['It turns into a running joke they plan to bring out again at dinner.','They agree it is the most fun either of them has had in days.']
  ],[
    '{A} and {B} come up with a dumb bit and agree to commit to it until someone catches on.','{A} and {B} start a harmless prank plan and swear each other to secrecy.'
  ]);
  H('getting-to-know',[
    ['{A} and {B} realize they have lived in the same house for days without having a real conversation, so they sit down {loc} and start from the beginning.','{A} and {B} finally have an actual get-to-know-you talk {loc}, away from anything game-related.'],
    ['{A} says {A.he} grew up {A.house}, and {B} describes {B.house}, and the two find out they have more in common than they thought.','They compare where they are from, what they do for a living and what they would be doing if they were not in the house.'],
    ['By the end they agree they should have talked sooner.']
  ]);
  H('bedroom-night',[
    ['{A} and {B} whisper {loc} long after lights-out, neither one able to sleep.','{A} wakes {B} up {loc} because {A.he} cannot sleep, and the two end up talking in the dark.'],
    ['{A} says the house feels louder at night than during the day, and {B} admits {B.he} has been worrying about what the next few days will bring.','They talk about who they trust and who they are not sure about, and {B} says the best thing about {A} is that {A.he} does not make it feel like a game.']
  ]);
  H('hot-tub',[
    ['{A} and {B} climb into the hot tub {loc} and stay there for a long stretch.','{A} and {B} relax {loc} for a while, talking about everything except the game.'],
    ['They joke that it is the best part of the day, then run through a quick list of the people they would like to see go next.','The conversation drifts to what they would do if they won the money, and {A} says {A.he} would {A.dream}.']
  ],[
    '{A} and {B} trade the day\'s funniest moments and agree it is the best part of the week.'
  ]);
  H('topic-chat',[
    ['{A} and {B} have a long conversation {loc} about {topic}, with {A} sharing a story {A.he} has been dying to tell.','{A} brings up {topic} {loc}, and {B} gets drawn in with a story of {B.his} own.'],
    ['They trade opinions and end up laughing at how seriously they are both taking it.']
  ],[
    '{A} and {B} get onto {topic} and find out they have wildly different takes.'
  ]);
  H('interest-chat',[
    ['{A} asks {B} {loc} how {B.he} got into {interest}, and {B} happily goes into the story.','{A} and {B} bond {loc} over {interest}, swapping stories about how they got started.'],
    ['{B} says it is the thing that keeps {B.him} sane in the house, and {A} admits {A.he} wants to try it when {A.he} gets out.']
  ]);
  H('getting-ready',[
    ['{A} and {B} get ready {loc}, trading makeup tips, outfit opinions and complaints about the one working mirror.','{A} and {B} crowd the mirror {loc}, joking about how long each of them takes to get ready.'],
    ['They end up talking about who is dressing up for the HOH room and who they are trying to impress.']
  ],[
    '{A} and {B} compare outfits and swap hair products, with {B} insisting {A} borrow a shirt.'
  ]);
  H('laundry',[
    ['{A} and {B} sort laundry {loc} and try to figure out who has been stealing socks.','{A} and {B} run into each other {loc} while doing laundry, and the chore turns into a half-hour chat.'],
    ['They end up trading complaints about the house, from the water pressure to the missing towels.']
  ],[
    '{A} and {B} sort laundry and argue over whose shirt got shrunk.'
  ]);
  H('dance-party',[
    ['{names} start an impromptu dance party {loc}, and the whole room joins in.','{A} puts on music {loc} and declares nobody is allowed to sit down, so {rest} end up dancing together.'],
    ['{B} does a dramatic dance solo that gets the whole group laughing, and it goes on until everyone is out of breath.']
  ]);
  H('storytime',[
    ['{A} and {B} trade embarrassing stories {loc}, with {A} confessing that {A.he} once {A.embar}.','{A} tells {B} {loc} how {A.he} once {A.embar}, and {B} tries to top it.'],
    ['{B} answers with a story of {B.his} own: {B.he} once {B.embar}, and they are both laughing too hard to continue.']
  ],[
    '{A} admits {A.he} once {A.embar}, and {B} answers with {B.his} own story.','{A} and {B} swap embarrassing stories, and {A} tells the one about {A.talent}.'
  ]);
  H('prize-dream',[
    ['{A} and {B} talk {loc} about what they would do with the money, with {A} saying {A.he} would {A.dream}.','{A} asks {B} {loc} what {B.he} would actually do with the prize, and the answer surprises {A}.'],
    ['{B} says {B.he} wants to {B.dream}, and {A} says hearing it makes the game feel more real.']
  ],[
    '{A} and {B} talk about what they would do with the money, and {A} says {A.he} wants to {A.dream}.','{A} says winning would mean {A.proud}, and {B} says the same about {B.proud}.'
  ]);
  H('snoring',[
    ['{A} brings up a delicate subject with {B} {loc}: {B}\'s snoring kept {A} up all night.','{A} complains to {B} {loc} that {A.he} did not sleep at all because of the noise in the bedroom.'],
    ['{B} is embarrassed and promises to sleep somewhere else, but the exchange leaves a bit of tension between them.']
  ]);
  H('would-you-rather',[
    ['{names} play a round of "would you rather" {loc}, with {A} reading the questions and {B} arguing for the worst possible option.','{names} spend a stretch {loc} on a "would you rather" game that gets louder as the questions get worse.'],
    ['The group splits over whether you would give up coffee or sunlight, and the argument carries on for a long time.']
  ]);
  H('cooking-fail',[
    ['{A} and {B} attempt to cook {food} {loc}, and it goes badly enough that the smoke alarm threatens to go off.','{A} burns dinner {loc}, and {B} refuses to eat any of it.'],
    ['They laugh it off and order the pantry to produce something edible, ending up with a plate of whatever is left.']
  ],[
    '{A} burns the {food} and {B} offers to fix it, making it worse.'
  ]);
  H('house-meeting-food',[
    ['{names} argue {loc} about the food situation, with {A} accusing someone of eating the portion {A.he} was saving.','{A} calls a mini meeting {loc} about the food, since {A.he} is tired of finding the pantry empty.'],
    ['{B} says everyone should be more careful about taking only their share, and the tension sticks around well after the meeting.']
  ]);
  H('rank-houseguests',[
    ['{A} and {B} rank the house {loc}: funniest, messiest, best cook and most likely to cry on finale night.','{A} and {B} make awards for the rest of the HouseGuests {loc}, naming {X} as the one who would win a talent show.'],
    ['They disagree about who deserves most dramatic, and laugh about who might vote for whom at the end.']
  ]);
  H('sunburn',[
    ['{A} shows {B} {loc} how badly sunburned {A.he} is, and {B} cannot stop laughing.','{A} gets burned {loc} and asks {B} to apply aloe, which turns into a lot of teasing.'],
    ['They joke that the sun is the only thing in the house that has stayed out of the game.']
  ]);
  H('proud-of-us',[
    ['{A} and {B} talk {loc} about how far they have come, and {A} says {A.he} never expected to last this long.','{A} tells {B} {loc} that {A.he} is proud of how the two of them have handled the pressure.'],
    ['They agree that having each other has been the best part of the house, and that they want to keep it that way.']
  ]);
  H('prank',[
    ['{A} and {B} plan a prank {loc}, with the target being whoever walks in first.','{A} recruits {B} for a harmless prank {loc} and the two hide behind the door waiting.'],
    ['It works better than either of them expected, and the victim takes it with a laugh.']
  ]);
  H('flirt-pool',[
    ['{A} and {B} flirt {loc}, with {A} teasing {B} about staring and {B} not denying it.','{A} and {B} keep finding reasons to sit near each other {loc}, and there is plenty of teasing.'],
    ['They both laugh it off, though neither is in a hurry to leave.','Nobody else seems to notice, or at least they are pretending not to.']
  ]);
  H('flirt-kitchen',[
    ['{A} and {B} flirt {loc}, with {A} borrowing {B}\'s shirt and {B} offering to make a snack.','{A} and {B} share a long, playful conversation {loc}, with lots of laughing and not much game talk.'],
    ['They both seem aware that the others are watching, and neither one is in a rush to end the conversation.']
  ]);
  H('crush-secret',[
    ['{A} and {B} step away {loc} for a private talk about whatever it is that has been developing between them.','{A} pulls {B} aside {loc} and finally asks what the two of them are doing.'],
    ['{B} says {B.he} likes {A} but is worried about how it would look in the game, and {A} says the same.','They agree to keep it low-key for now and see how things go, and promise to be honest with each other.']
  ]);
  H('gossip-annoying',[
    ['{A} vents to {B} {loc} about {X}, who has been {gripe}.','{A} tells {B} {loc} that {X} is wearing on {A.him}, mostly because of {gripe}.'],
    ['{B} agrees and adds that {X} has been the same with {B.him}, and the two decide to keep their distance for a while.','{B} suggests not saying anything yet, since {X} could end up being useful later in the week.']
  ],[
    '{A} unloads about {X}, who keeps {gripe}, and {B} offers to deal with it later.'
  ]);
  H('gossip-shady',[
    ['{A} tells {B} {loc} that something feels off about {X}, pointing to {gripe2}.','{A} asks {B} {loc} whether {B.he} has noticed {X} acting strangely lately, citing {gripe2}.'],
    ['{B} has noticed the same thing and says {B.he} will keep an eye on it before saying anything to {X}.','They agree to compare notes later in the week before deciding whether it matters.']
  ],[
    '{A} brings up {gripe2} and wonders out loud whether {X} can be trusted.'
  ]);
  H('gossip-nice',[
    ['{A} tells {B} {loc} how much {A.he} likes {X}, calling {X} one of the most genuine people in the house.','{A} and {B} spend a while {loc} raving about {X}, who has been a bright spot in the house.'],
    ['They agree {X} is someone they would want to work with, and talk about how to keep {X} in their circle.']
  ],[
    '{A} and {B} agree that {X} is someone they would trust in a pinch.'
  ]);
  H('petty-argument',[
    ['{A} and {B} bicker {loc} over something small that has been building for days, and the conversation keeps getting more pointed.','{A} calls out {B} {loc} for a comment {A.he} took the wrong way, and {B} says {A} is overreacting.'],
    ['Neither one apologizes, and the two split up with the issue unresolved.']
  ]);
  H('confront-trust',[
    ['{A} confronts {B} {loc} about something {A.he} heard that {B} said, and asks to hear it directly from {B.him}.','{A} asks {B} {loc} whether {B} actually said what another HouseGuest is claiming.'],
    ['{B} denies it and says someone is stirring the pot, but {A} is not fully convinced and the conversation ends coolly.']
  ]);
  H('big-blowup',[
    ['A blowup erupts {loc} when {A} accuses the group of whispering behind {A.his} back, and {B} snaps back that nobody is out to get {A.him}.','{names} get into a loud argument {loc}, with {A} saying the whole house is sick of the whispering.'],
    ['The rest try to calm things down, and the argument breaks up with nothing settled.']
  ]);
  H('apology',[
    ['{A} apologizes to {B} {loc} for the way {A.he} acted earlier, saying it was stress and not personal.','{A} seeks out {B} {loc} to clear the air after a rough day, owning up to what {A.he} said.'],
    ['{B} accepts it and admits {B.he} was feeling bad about it too, and the two hug.']
  ]);
  H('jealous',[
    ['{A} tells {B} {loc} that it feels like {B} has been spending a lot of time with {X} lately and leaving {A.him} out.','{A} admits to {B} {loc} that {A.he} is jealous of how close {B} and {X} have gotten.'],
    ['{B} insists nothing has changed, but the two leave the conversation still uneasy.']
  ]);
  H('rant-hot',[
    ['{A} vents loudly {loc} about {X}, who has been {gripe}, saying {A.he} is one more comment away from blowing up.','{A} cannot hold it in anymore and rants about {X} {loc}, saying {X} has been {gripe}.'],
    ['{B} listens and calms {A} down, then suggests saving the argument for when it can actually help the game.']
  ]);

  /* ===== highlights: the week's competition cycle and strategy ===== */
  H('pre-noms-worry',[
    ['{A} asks {B} {loc} whether {B.he} thinks {A.he} is safe this week, since {hoh} has not said a word about where {A.he} stands.','{A} is visibly nervous {loc} and presses {B} to be straight about whether {A.he} is on {hoh}\'s radar.'],
    ['{B} says what {B.he} has heard is that {hoh} wants a bigger name on the block, though {B.he} admits nobody has actually confirmed anything.','{B} promises to listen for anything and report back, but warns {A} that {hoh} has been keeping the plans close.']
  ],[
    '{A} circles back to whether {hoh} could be coming after {A.him}, and {B} says the best thing to do is stay visible and stay friendly.'
  ]);
  H('hoh-room-plan',[
    ['{A} brings {B} up to the HOH room and closes the door to walk through the plan for the week: {hn1} and {hn2} are the targets, and {A} wants to know whether {B} is comfortable with that.','{A} pulls {B} into the HOH room for a private talk about the nominations, saying {hn1} and {hn2} are the names {A.he} is leaning toward.'],
    ['{B} says {hn1} is the bigger threat in comps but is worried that putting {hn2} up could stir up the friends {hn2} has, and {A} says that is a risk {A.he} is willing to take.','{B} agrees with the plan, but asks {A} to make sure {B} is not left exposed if the vote goes sideways.','{A} says the main thing is keeping the target off the people who matter most to the house, and {B} points out how many people have been lining up to pitch their own case.'],
    ['{A} asks {B} to keep it quiet until the ceremony, and {B} says the plan stays between the two of them.']
  ],[
    '{A} runs the nomination plan by {B} again, and {B} says it is a clean play.'
  ]);
  H('hoh-cam-pre',[
    ['{A} sits alone in the HOH room and goes over the week out loud: {A.he} is leaning toward putting up {hn1} and {hn2}, but the power of veto is the wildcard.','Alone in the HOH room, {A} weighs the nominations out loud, saying it is the first time {A.he} has felt the pressure of the decision.'],
    ['{A} says whoever goes up needs to be a name nobody will protect too loudly, and that making a deal with the wrong person could cost {A.him} a week.']
  ]);
  H('hoh-explains',[
    ['{A} calls {B} aside {loc} to explain the nomination, telling {B} it is nothing personal and that {A.he} needed to put up a name that made sense to the house.','{A} sits {B} down {loc} before the ceremony and tells {B} that {B.he} is going on the block, framing it as a numbers move.'],
    ['{B} takes it quietly, then asks whether {A} will be gunning for the replacement nominee and what the plan is if the veto is used.','{B} says {B.he} thought the two of them had an understanding, and {A} replies that this is the only way {A.he} sees it working.','{A} promises {B} is not the real target and that {B.he} should stay calm, but {B} does not look convinced.'],
    ['{B} leaves the conversation planning to campaign hard to anyone willing to listen.']
  ],[
    '{A} reminds {B} one last time that this is a game move and not personal.'
  ]);
  H('nominee-reacts',[
    ['{A} breaks down {loc} after being nominated, and {B} sits with {A.him} trying to talk {A.him} down.','{A} vents to {B} {loc} about being on the block, saying {A.he} did not see it coming.'],
    ['{B} says the first thing to do is figure out who is actually safe and start counting votes, and tells {A} to stay positive and keep playing for the veto.','{B} points out that nominees have come back from worse, and that the vote is still days away.'],
    ['{A} pulls it together by the end and says {A.he} will fight for the veto.']
  ],[
    '{A} says the plan is to win the veto and make sure nobody forgets who {A.he} has been loyal to.'
  ]);
  H('nominee-blowup',[
    ['{B} confronts {A} {loc} about the nomination, saying {B.he} thought the two of them were safe with each other.','{B} corners {A} {loc} the moment the ceremony ends, upset about being on the block.'],
    ['{A} stays calm and says the decision is final, but {B} fires back that {A} is making a mistake and that {B.he} will remember who stood by {B.him} when the week is over.','The conversation gets louder before {A} tells {B} to take a walk and cool off.']
  ]);
  H('noms-speculate',[
    ['With nominations scheduled for tonight, {A} and {B} spend a stretch {loc} guessing who {hoh} will put up, running through who {hoh} has been closest to and who {hoh} has had issues with.','{A} and {B} talk about the nominations coming tonight, with {A} predicting {hoh} will go after the biggest competition threat in the house.'],
    ['{B} says the safest thing is to avoid being seen near anyone {hoh} dislikes, and {A} says {A.he} is already doing that.','They agree that no matter who goes up, the veto will decide everything, and that {A.he} and {B.he} should be ready to play for it.']
  ]);
  H('veto-pre',[
    ['{A} and {B} talk through the veto players ({pp}) {loc} and figure out who is most likely to win it, with {A} saying the real question is whether the winner would use it.','{A} and {B} read the veto field of {pp} {loc}, arguing about who has the best chance and whether it is worth worrying about at all.'],
    ['{B} points out that a veto used on {n1} would put the house right back where it started, with {hoh} choosing a replacement.','They agree the best case is one of their friends winning it, and talk through who could be approached to put in a good word.']
  ]);
  H('veto-day-morning',[
    ['{names} wake up to the news that the veto competition is tonight and spend the morning {loc} trading nerves, rumors about what the competition will be and bets on who wins.','The house spends the morning {loc} on veto nerves, with {A} predicting a physical competition and {B} insisting it will be a memory game.'],
    ['{A} reminds the group that whoever wins controls the week, and the room goes quiet for a moment before the jokes start up again.']
  ]);
  H('veto-day-ready',[
    ['{names} gather {loc} before the veto players are called, with {A} trying to calm the nerves of the players and {B} stretching.','{names} spend the early evening {loc} getting ready for the veto competition, with {A} offering last-minute advice to anyone who will listen.']
  ]);
  H('nominee-asks-pov',[
    ['{B} approaches {A} {loc} after the win and asks for a straight answer on whether {A} will use the veto, reminding {A} of everything {B} has done for {A.him} so far.','{B} makes the case to {A} {loc}, saying {B.he} should be the one coming off the block and that {A} will not regret it.'],
    ['{A} says {A.he} has not made a final decision and wants to hear what {hoh} is planning before committing to anything.','{A} thanks {B} for the pitch but says {A.he} needs to think about what happens to {A.his} own game if the veto is used.'],
    ['{B} leaves feeling like nothing was really promised.']
  ],[
    '{B} goes back to ask {A} one more time for a decision, and {A} says it will come before the ceremony.'
  ]);
  H('pov-hoh-negotiate',[
    ['{A} and {B} meet {loc} to talk through the veto, with {A} wanting to know who {B} would put up if the veto is used.','{B} tries to persuade {A} {loc} to leave the nominations as they are, and {A} says {A.he} needs to see the benefit.'],
    ['{A} says {A.he} is willing to keep the nominations the same only if {B} promises to protect {A.him} for the rest of the week, and {B} agrees.','{B} says the replacement would be someone from the other side of the house, and {A} says that is something {A.he} can work with.'],
    ['They shake on it, though each keeps a backup plan in mind.']
  ]);
  H('pov-cam',[
    ['Fresh off the veto win, {A} tells the cameras {A.he} is relieved to be safe and is thinking hard about whether to use it.','{A} is in the bedroom going over the options after winning the veto, saying the decision will shape the rest of the season.'],
    ['{A} says people have been lining up all night to ask for favors, and that it is hard to pick between friendship and game.']
  ]);
  H('post-ceremony',[
    ['{A} and {B} reflect {loc} on the veto ceremony, with {A} saying the decision {A.he} saw was not the one {A.he} predicted.','{A} and {B} pick apart the veto ceremony {loc}, deciding whether it changes the numbers for the week.'],
    ['{B} says it shifts the vote counts and that whoever is on the block now has {A.his} and {B.his} full attention.','They agree to talk to the rest of the house about where the votes stand before the eviction.']
  ]);
  H('repl-reacts',[
    ['{A} has a rough time {loc} after being named the replacement nominee, and {B} tries to comfort {A.him}.','{A} vents to {B} {loc} about being the replacement, saying {A.he} was supposed to be safe this week.'],
    ['{B} says {A.he} is not going to let {A} go without a fight and that the two of them will work on getting the votes.']
  ]);
  H('campaign-early',[
    ['{A} starts campaigning to {B} {loc}, laying out why {A.he} should be the one who stays and what {A.he} could offer {B} in return. {pledge}.','{A} makes an early pitch to {B} {loc}, saying {A.he} has been loyal to {B} from the beginning. {pledge}.'],
    ['{A} walks away unsure if it was a real commitment or just kindness.']
  ],[
    '{A} makes one more pitch to {B}, and {B} says {B.he} needs to see where the votes land before saying anything.'
  ]);
  H('vote-count',[
    ['{A} and {B} count votes {loc}, and they think the numbers are on {goer}\'s side, with a {tally} split looking likely.','{A} and {B} run through the vote {loc}, agreeing it looks like a {tally} vote with {goer} on the wrong side of it.','{A} and {B} count heads {loc}, and neither of them can find the votes to save {goer}.'],
    ['{B} says the one thing that could change it is a last-minute flip from {stayer}\'s camp, and {A} says it is worth keeping an eye on.']
  ],[
    '{A} and {B} run the count one more time, and the answer is the same.'
  ]);
  H('vote-intent',[
    ['{A} tells {B} {loc} that {A.he} plans to vote for {vt}, saying the decision was an easy one.','{A} and {B} talk about the vote {loc}, with {A} saying {vt} is {A.his} choice and has been all week.'],
    ['{B} says {B.he} wants to know who else is on board so there are no surprises on Thursday.','{B} asks whether anyone has approached {A} about a flip, and {A} says nobody has.']
  ]);
  H('alliance-meet',[
    ['{names} of {ally} meet {loc} to talk through the week, with {A} asking everyone to confirm who they are voting for before the ceremony.','{ally} (made up of {names}) meet {loc}, with {A} running the meeting and asking for a status report from each member.'],
    ['{B} says the group has to stay disciplined and not let outside conversations pull anyone away, and {A} points out that a lot of people are trying to get in the group\'s ear.','They go through the nominations, and the group agrees to stay together and not let any one member get picked off.'],
    ['They end by reaffirming their loyalty to each other, though not everyone sounds equally sure.']
  ]);
  H('alliance-hang',[
    ['{names} of {ally} spend the afternoon {loc}, mostly joking around and keeping up the appearance that nothing has changed.','{ally} hang out {loc}, with {A} saying this is the group that is going to the end.'],
    ['Every so often the conversation drifts toward the game, but the group keeps it light.']
  ]);
  H('alliance-protect',[
    ['{A} tells {B} and {C} of {ally} {loc} that {A.he} needs to know where the group stands, since {A.he} is on the block this week.','{A} pleads {A.his} case to {B} and {C} {loc}, asking for a commitment from {ally} before the vote.'],
    ['{B} and {C} reassure {A} that {A.he} has the group\'s support, though {C} later says {C.he} wants to see where the numbers are before promising anything.']
  ]);
  H('alliance-hoh-friction',[
    ['{A} confronts {B} {loc} about the nomination, saying {A.he} thought {ally} was supposed to be safe from the block.','{A} tells {B} {loc} that putting {A.him} up is a violation of what {ally} stands for.'],
    ['{B} says {B.he} had to do it for the sake of the game and that {A.he} was not the real target, but {A} says {A.he} will remember it.']
  ]);
  H('nominees-together',[
    ['{A} and {B} are both on the block, and spend time {loc} figuring out who can be trusted and how to get the votes, with {A} saying neither one of them will win by fighting each other.','{A} and {B}, who share the block this week, meet {loc} to talk about how to stay in the house.'],
    ['They agree to split up the house and campaign to different people, and promise each other that whichever one stays will not hold a grudge.']
  ]);
  H('rumor-mill',[
    ['A group of {countw}, including {names}, trade rumors {loc} about who is on the outs with {hoh}, who has been talking to whom and what might happen at the vote.','{names} swap rumors {loc} about the week, with {A} claiming {A.he} heard {X} is the real target.'],
    ['Nobody can confirm anything, but the talk leaves a few of them looking over their shoulders.']
  ]);
  H('endgame',[
    ['{A} and {B} start talking about the end game {loc}, discussing who they could beat in a final two and who would have the jury votes.','{A} and {B} lay out their plans for the final stretch {loc}, with {A} saying the cut has to come from the people who could win.'],
    ['{B} says the bigger issue is that everyone in the house knows what is coming, and it is time to make moves.']
  ]);
  H('jury-talk',[
    ['{A} and {B} talk about the jury {loc}, wondering who will be bitter and who will vote on gameplay.','{A} and {B} debate how the jury will see the game {loc}, with {A} saying the first evictees will not be forgiving.'],
    ['They agree the best thing to do is be honest with everyone before they leave.']
  ]);
  H('plan-hoh',[
    ['{A} and {B} plan what to do if one of them wins HOH next week, with {A} saying {X} is the first name that comes to mind.','{A} and {B} map out their HOH plans {loc}, with {A} arguing for going after a threat and {B} pushing for a quieter route.'],
    ['They settle on keeping their options open and talking again after the next competition.']
  ]);
  H('hoh-safe-friend',[
    ['{A} tells {B} {loc} that {B.he} is safe this week, and that {A.he} is putting up {hn1} and {hn2} instead.','{A} reassures {B} {loc} that the nominations will not affect the two of them.'],
    ['{B} says thank you, and promises to keep it to {B.him}.']
  ]);
  H('prev-evict-react',[
    ['{names} talk about {out}\'s eviction {loc}, with {A} saying {A.he} did not expect it to go the way it did.','{names} discuss the aftermath of {out}\'s eviction {loc}, and wonder how it changes the vote counts and the alliances in the house.'],
    ['The conversation turns to who the next target might be, and {B} looks uneasy.']
  ]);
  H('new-hoh-reaction',[
    ['{names} react to {hoh} winning HOH {loc}, going back and forth about who is safe and who is on {hoh}\'s radar.','Now that {hoh} has won, {names} talk about what it means {loc}.'],
    ['{A} says the best bet is to stay close to {hoh} and avoid causing trouble, and {B} agrees.']
  ]);
  H('hoh-celebrates',[
    ['{A} shows {B} around the HOH room, laughing about the photos and the letters from home.','{A} takes {B} on a tour of the room and shows off the prize basket.'],
    ['{B} says the room is nicer than anything in the house, and {A} says {A.he} plans to enjoy it for the week.']
  ]);
  H('vote-confront',[
    ['{A} confronts {B} {loc} about the way {B.he} voted last week, wanting to know why {B} turned on {out}.','{A} brings up the vote with {B} {loc}, asking why {B.he} did not tell {A.him} what was coming.'],
    ['{B} says {B.he} did what was best for {B.his} own game and that it was not personal.']
  ]);
  H('vote-thanks',[
    ['{A} thanks {B} {loc} for sticking with the group on the vote that sent {out} out of the house.','{A} and {B} reflect {loc} on the vote that sent {out} home, agreeing it was the right call.'],
    ['They agree to keep the alliance tight going into next week.']
  ]);
  H('returnee-back',[
    ['{names} discuss {returnee}\'s return {loc}, with {A} wondering how {returnee} will play after coming back.','{names} talk about {returnee} being back {loc}, and a few of them worry about what {returnee} knows.'],
    ['They agree the first priority is working out who {returnee} will go after.']
  ]);
  H('returnee-cam',[
    ['{A} tells the cameras {A.he} cannot believe {A.he} is back in the house, and that {A.he} plans to play differently the second time around.','{A} says returning to the game is a second chance and that {A.he} has a clear idea of who got {A.him} out.']
  ]);
  H('toad-complain',[
    ['{names} complain {loc} about the Ve-Toad costumes, with {A} saying the toad outfit is the worst part of the week.','{A} grumbles {loc} that the toad costume is humiliating, and the group laughs.'],
    ['They joke about a toad revolt, and {B} says nobody is allowed to forget this when the money is on the line.']
  ]);
  H('hex-aftermath',[
    ['{names} go over what happened with the Hex last time, still unsure what to make of {hexuser}\'s decision.','{names} replay {hexuser}\'s use of the Hex {loc} and what it means for the rest of the season.']
  ]);
  H('self-evict-react',[
    ['{names} talk about {selfev} walking out of the house {loc}, with {A} saying {A.he} never expected it.','{names} react {loc} to {selfev}\'s departure and how it changes the game.']
  ]);
  H('entry-newbie',[
    ['{names} question {entrant} {loc} about how {entrant} got into the house so late.','{A} asks {entrant} {loc} what it was like to walk in as the last HouseGuest.']
  ]);
  H('bracelet-chat',[
    ['{names} talk about who got a Friendship Bracelet {loc}, with {A} wondering what it means for the group.','{names} compare Friendship Bracelets {loc}, with {A} wanting to know who got one and why.']
  ]);
  H('temp-react',[
    ['{names} talk through the Temptation Competition {loc}, with {A} saying {tempwin} winning immunity changes the week.','{names} react {loc} to the Temptation Competition, with {A} saying {temploser} finishing last means {temploser} is the third nominee.']
  ]);
  H('firstpress-cam',[
    ['{A} tells the cameras {A.he} took the $25,000 and is not sure how {A.he} feels about it.']
  ]);
  H('den-cam',[
    ['{A} tells the cameras about the Den of Temptation and what {A.he} chose.']
  ]);
  H('tree-cam',[
    ['{A} talks to the cameras about what {A.he} won from the Tree of Temptation.']
  ]);
  H('cam-hoh-post',[
    ['{A} tells the cameras {A.he} nominated {n1} and {n2}, and that the plan is to keep the target hidden.']
  ]);
  H('cam-nominee',[
    ['{A} tells the cameras what being a nominee feels like and how {A.he} plans to win the veto.']
  ]);
  H('cam-eviction-nerves',[
    ['{A} talks to the cameras on eviction day, saying {A.he} is nervous about the vote.']
  ]);
  H('cam-temp',[
    ['{A} tells the cameras {A.he} finished last in the Temptation Competition and is now a nominee.']
  ]);

  /* ===== highlights: strategy circles, drama and threads ===== */
  H('target-debate',[
    ['{names} debate {loc} whether {X} or {Y} should be the target if the chance comes, with {A} arguing {X} is the bigger competition threat and {B} saying {Y} is the one with the stronger social game.','A small group of {countw} — {names} — weighs {X} against {Y} as a long-term target {loc}, ending up split over which one is more dangerous at the end.'],
    ['{B} points out that going after either one would need the numbers, and the group agrees to hold off until they see who wins HOH.','{A} says the group should not wait too long, because whoever gets the first move will decide the order.']
  ],['{A} brings up {X} versus {Y} as a target and says the answer will depend on who is still around in two weeks.']);
  H('loyalty-or-move',[
    ['{names} of {ally} talk {loc} about whether {X} can still be trusted, with {A} saying {X} has been hard to read lately.','{A} raises doubts about {X} to {rest} {loc}, suggesting {X} may be working with people outside {ally}.'],
    ['The group agrees to keep an eye on {X} but not to cut ties yet, though {B} says it might be time to make a move before {X} does.']
  ]);
  H('final-two-talk',[
    ['{A} and {B} have the final two conversation {loc}, with {A} asking {B} to confirm the two of them are taking each other to the end.','{A} and {B} talk {loc} about what a final two between them would look like, and who would have the better case to the jury.'],
    ['{B} says {B.he} has not made that deal with anyone else and means it, though {A} notes everyone says the same thing.','They shake on it, and agree that if either of them gets a better offer, they have to say so first.']
  ],['{A} asks {B} whether the final two deal is real, and {B} swears it is.']);
  H('who-is-loyal',[
    ['{names} go around {loc} on who is actually loyal in the house, with {A} saying {X} and {Y} are the two {A.he} would trust the least.','{names} have a frank talk {loc} about who has been the most reliable, and who has been playing both sides.'],
    ['They disagree about {X}, and the conversation ends with a list of names to watch.']
  ]);
  H('jury-talk-long',[
    ['{names} talk {loc} about how the jury will vote, and who in the house has the best chance of getting votes.','{names} spend a long stretch {loc} on the jury, with {A} saying the first few evictees will be the hardest to win over.'],
    ['{B} says the best approach is to be honest about every move and not leave anyone feeling blindsided.']
  ]);
  H('comp-recap-hoh',[
    ['{names} go back over the {hohcomp} competition {loc}, with {A} saying {hoh} won because {hoh} was prepared and the rest of the house was not.','{names} replay the {hohcomp} competition {loc}, with a few of them second-guessing where they went wrong.'],
    ['They agree the result changes the house, and that everyone needs to figure out where {hoh} stands.']
  ]);
  H('comp-recap-pov',[
    ['{names} break down the {povcomp} competition {loc}, with {A} saying {pov} had the edge from the start.','{names} replay the {povcomp} competition {loc} and talk about what {pov} winning means for the week.']
  ]);
  H('info-trade',[
    ['{A} and {B} compare notes {loc} on what {X} has been telling each of them, and realize {X} has been giving them two different stories.','{A} tells {B} {loc} what {X} said about {B}, and {B} says {B.he} heard something different.'],
    ['They agree to stay quiet and see how long {X} keeps it up.']
  ]);
  H('manipulation-pitch',[
    ['{A} tries to steer {B} {loc} toward a plan {A.he} has been shaping all week, framing it as {B}\'s idea.','{A} pitches {B} {loc} on a new target, making it sound like the only safe option.'],
    ['{B} says {B.he} will think about it but is wary of how convenient it is.']
  ]);
  H('suspicion-vent',[
    ['{A} vents to {B} and {C} {loc} about {rc}, saying the more {A.he} thinks about it the less it adds up.','{A} unloads on {B} and {C} {loc} about {rc}, worried it is a sign someone is working against {A.him}.'],
    ['{B} says to wait for more information before reacting.']
  ]);
  H('plan-checkin',[
    ['{A} and {B} catch up {loc} about {rc}, comparing who still has the same plan and who seems to be wavering.','{A} follows up with {B} {loc} on {rc}, asking whether anything has changed.'],
    ['{B} says nothing has changed, and they leave the plan as it is.']
  ]);
  H('strategic-mistake',[
    ['{A} confesses to {B} {loc} that {A.he} said something to {X} that {A.he} should not have.','{A} admits to {B} {loc} that {A.he} slipped up in a conversation with {X}, and needs help damage-controlling.'],
    ['{B} says the best fix is to get ahead of it and tell the group before it spreads.']
  ]);
  H('numbers-count',[
    ['{names} count votes {loc}, and they think {noms} will not have enough to flip the house and expect {goer} to go.','{names} go through the numbers {loc} with {noms} on the block, and the count looks tough for the nominees.'],
    ['{A} says the only way it changes is if someone breaks ranks.']
  ]);
  H('backup-plan',[
    ['{names} meet in the HOH room to build a backup plan in case the veto is used, with {A} saying the replacement should be someone who will not fight back.','In the HOH room, {names} work through a backup plan for the veto, weighing who could be named if {n1} comes off.'],
    ['{B} suggests a name, and {A} says {A.he} will decide once the veto is played.']
  ]);
  H('campaign-group',[
    ['{A} pleads {A.his} case to {rest} {loc}, saying the house needs to keep {A.him} and listing everything {A.he} has done for each of them.','{A} works the room {loc}, asking {rest} where they stand on the vote.'],
    ['Nobody gives a firm answer, and {A} leaves unsure.']
  ]);
  H('bloc-meeting',[
    ['{names} meet {loc} to lock in the vote, with {A} saying the group has the numbers if everyone sticks to the plan.','{names} get together {loc} to confirm they are on the same page for the eviction vote.'],
    ['Everyone confirms, and they agree not to talk about it with anyone outside the group.']
  ]);
  H('hoh-room-hangout',[
    ['{names} pile into the HOH room, laughing at the photos and dividing up the HOH snacks.','{A} invites {rest} up to the HOH room, and the group spends a while there joking around.']
  ]);
  H('nom-confrontation',[
    ['{B} goes up to {A} {loc} and asks why {B.he} was nominated, and the talk quickly turns tense.','{B} confronts {A} {loc} about the nomination, saying {A.he} had no right to put {B.him} up.'],
    ['{A} says it was not personal, but {B} says it feels pretty personal from where {B.he} is standing.']
  ]);
  H('rumor-confront',[
    ['{A} confronts {B} {loc} about something {X} told {A.him} that {B} said, and {B} denies it.','{A} brings up what {X} told {A.him} about {B} {loc} and asks for an explanation.'],
    ['{B} says {X} is lying, and the conversation ends without anyone being convinced.']
  ]);
  H('behind-the-back',[
    ['{A} confronts {B} {loc} about comments {B} made behind {A.his} back, and {B} gets defensive.','{A} tells {B} {loc} that {A.he} heard what {B} was saying about {A.him}.'],
    ['They trade accusations, and the talk ends with both of them stewing.']
  ]);
  H('alliance-argument',[
    ['{names} of {ally} argue {loc} over how to vote, with {A} saying {B} is not committed and {B} insisting the plan is flawed.','{ally} members {names} have a disagreement {loc} about the vote, and nobody gives ground.'],
    ['{C} tries to mediate but ends up frustrated too.']
  ]);
  H('comp-fight',[
    ['{names} argue {loc} about the competition, with {A} accusing {B} of not trying.','{A} and {B} snap at each other {loc} over how the last competition went.']
  ]);
  H('passive-aggressive',[
    ['{names} trade passive-aggressive comments {loc}, with {A} saying {A.he} noticed people have not been doing their share.','{A} makes a pointed remark {loc} about people who do not pitch in, and the room gets quiet.']
  ]);
  H('vent-long',[
    ['{A} vents to {B} {loc} for a good while about {X}, listing everything {X} has done to wear {A.him} down.','{A} unloads on {B} {loc} about {X}, who has been {gripe}.'],
    ['{B} listens and agrees, and suggests being patient until the right moment comes.']
  ],['{A} comes back to {X}, and {B} says it may be time to decide what to do about it.']);
  H('you-have-changed',[
    ['{A} tells {B} {loc} that {B.he} has changed since the start of the game, and {B} says that is what happens when the stakes go up.','{A} and {B} have a frank talk {loc} about how the friendship has shifted.'],
    ['Neither one gives much ground.']
  ]);
  H('house-fight-noms',[
    ['A large argument breaks out {loc} over the nominations, with {A} and {B} leading the shouting and a big part of the house caught in the middle.','The house splits {loc} over the nominations, with {names} all weighing in.'],
    ['It takes a while for the room to calm down.']
  ]);
  H('house-meeting',[
    ['{A} calls a house meeting {loc} to address how things have been going, and the group airs complaints about the chores, the noise and the tension.','The house gathers {loc} for a meeting about the mood in the house.'],
    ['Some of the complaints are settled, others are not.']
  ]);
  H('argument-makeup',[
    ['{A} and {B} patch things up {loc} after {rc}, each admitting {A.he}/{B.he} was partly at fault.'.replace('{A.he}/{B.he}','they were'),'{A} approaches {B} {loc} to clear the air about {rc}, and {B} says {B.he} is ready to move on.'],
    ['They hug it out.']
  ]);
  H('argument-cold',[
    ['{A} and {B} avoid each other {loc} after {rc}, and the cold atmosphere is noticeable to everyone around.','{A} tells {B} {loc} that {A.he} is not ready to talk about {rc}.']
  ]);
  H('rumor-resolved',[
    ['{A} and {B} clear up the confusion {loc} about {rc} after checking with a few people.','{A} reports back to {B} {loc} that {rc} was a misunderstanding.']
  ]);
  H('rumor-worse',[
    ['{A} tells {B} {loc} that {rc} keeps getting worse the more {A.he} digs.','{A} and {B} talk {loc} about {rc}, and the more they compare notes, the less they trust each other\'s sources.']
  ]);
  H('secret-checkin',[
    ['{A} checks in with {B} {loc} about {rc}, and {B} says {B.he} appreciates {A} being there.']
  ]);
  H('cold-shoulder',[
    ['{C} notices {A} and {B} not speaking and asks {A} {loc} what is going on, and {A} says {A.he} would rather not talk about it.','{A} and {C} talk {loc} about the tension between {A} and {B}.']
  ]);
  H('friendship-grows',[
    ['{A} tells {B} {loc} that {A.he} did not expect to become close with {B.him}, and {B} says the feeling is mutual.','{A} and {B} talk {loc} about how much closer they have become since the start of the game.'],
    ['They agree to look out for each other.']
  ]);
  H('friendship-drifts',[
    ['{A} and {B} have an awkward talk {loc} about the way they have grown apart.','{A} asks {B} {loc} whether something has changed between them, and {B} gives a vague answer.']
  ]);
  H('showmance-friends',[
    ['{names} tease {anchorName} {loc} about the connection with {X}.'.replace('{anchorName}','{A}'),'{A}\'s friends ask {A.him} {loc} what is going on with {X}, and {A} says it is nothing serious.']
  ]);
  H('house-speculation',[
    ['{names} speculate {loc} about who {hoh} will nominate, with {A} guessing {hoh} will go after the biggest threat.','{names} trade guesses {loc} about {hoh}\'s plans for the week.']
  ]);
  H('house-nom-reaction',[
    ['{names} react {loc} to the nominations of {noms}, with {A} saying it was not the choice {A.he} expected.','{names} talk about {n1} and {n2} being on the block {loc} and what it means for the week.']
  ]);
  H('house-pov-watch',[
    ['{names} go over {pov}\'s veto win {loc}, with {A} wondering whether {pov} will use it.','{names} talk {loc} about whether {pov} will use the veto and what it will mean for the nominees.']
  ]);
  H('eviction-eve-chatter',[
    ['{names} talk {loc} about the eviction coming up, with {A} saying {A.he} is sure {goer} is the one going.','{names} spend the evening {loc} speculating about the vote.']
  ]);
  H('gossip-circle',[
    ['{names} swap gossip {loc} about {X}, with {A} saying {X} has been acting strange.','A group of {countw} trades gossip {loc} about what {X} has been up to.']
  ]);
  H('three-way-talk',[
    ['{A}, {B} and {C} talk {loc} about {X}, with {A} saying {X} seems like someone who cannot be trusted.','{A}, {B} and {C} huddle {loc} to talk about {X} and what to do about {X.him}.'.replace('{X.him}','{X}')]
  ]);
  H('alliance-big-meeting',[
    ['{names} of {ally} meet {loc} for a big check-in, with {A} asking each member to confirm they are staying loyal.','{ally} holds a meeting {loc} to talk about the next few weeks.'],
    ['Everyone pledges loyalty, though a couple of members seem hesitant.']
  ]);
  H('goodbye-eve',[
    ['The house spends the evening {loc} saying early goodbyes to the nominees, with {A} promising to stay in touch after the show.']
  ]);

  /* ===== highlights: diary-room style cams, personal talks, big social moments ===== */
  H('cam-mood',[
    ['{A} tells the cameras {A.he} is having a hard day, saying {A.he} misses {A.sib} and could use a familiar voice.','{A} sits {loc} and talks to the cameras about how tired {A.he} is of being "on" every hour of the day.','{A} confides to the cameras that the house wears on {A.him}, and that thinking about {A.proud} is what keeps {A.him} going.']
  ]);
  H('cam-paranoid',[
    ['{A} tells the cameras {A.he} thinks something is going on behind {A.his} back, pointing to {gripe2}.','{A} says {loc} that people keep stopping their conversations when {A.he} walks in, and {A.he} cannot tell if it is nerves or real.']
  ]);
  H('cam-late',[
    ['{A} is up late {loc} talking to the cameras about how strange the house is at night, and how {A.he} cannot stop thinking about the week.','Awake long after everyone else, {A} tells the cameras {A.he} is trying to figure out who {A.he} can truly trust.']
  ]);
  H('cam-strategy',[
    ['{A} lays out the state of {A.his} game to the cameras: a handful of people {A.he} trusts, a handful {A.he} cannot read, and one {A.he} is sure is coming for {A.him}.','{A} runs through {A.his} options for the week to the cameras, saying {A.he} needs to decide who is worth keeping close.']
  ]);
  H('cam-annoyed',[
    ['{A} tells the cameras {X} is wearing on {A.him}, and that {A.he} is running out of patience with {X}\'s habit of {gripe}.','{A} says to the cameras that {X} has become hard to be around lately.']
  ]);
  H('cam-praise',[
    ['{A} tells the cameras {A.he} is glad to have met {X}, calling {X} one of the best people {A.he} has met in a long time.']
  ]);
  H('cam-showmance',[
    ['{A} tells the cameras {A.he} is falling for someone in the house and has no idea what to do about it.']
  ]);
  H('first-real-chat',[
    ['{A} and {B} finally sit down {loc} for a real conversation, with {A} describing growing up with {A.sib} and {B} talking about {B.house}.','{A} and {B} spend a while {loc} getting to know each other, trading stories about home and what they do for a living.']
  ]);
  H('hobbies-chat',[
    ['{A} and {B} talk {loc} about what they do for fun, with {A} saying {A.he} would {A.dream} if {A.he} had the time.','{A} and {B} trade stories {loc} about hobbies, and {B} says {B.he} {B.talent}.']
  ]);
  H('family-talk',[
    ['{A} and {B} talk {loc} about their families, with {A} describing {A.sib} and {B} describing {B.sib}.','{A} tells {B} {loc} how much {A.he} misses {A.sib}, and {B} shares how hard it has been to be away from {B.sib}.'],
    ['They both go quiet for a while after.']
  ]);
  H('childhood-stories',[
    ['{A} tells {B} {loc} that as a kid {A.he} {A.kid}, and {B} laughs and says {B.he} {B.kid}.','{A} and {B} trade childhood stories {loc}: {A} once {A.embar}, and {B} {B.kid}.']
  ]);
  H('embarrassing-swap',[
    ['{A} and {B} swap their most embarrassing stories {loc}, with {A} admitting {A.he} once {A.embar} and {B} topping it with the time {B.he} {B.embar}.']
  ]);
  H('dreams-future',[
    ['{A} and {B} talk about what they want after the game {loc}, with {A} saying {A.he} wants to {A.dream}.','{A} tells {B} {loc} about the future {A.he} pictures, and {B} says {B.he} wants to {B.dream}.']
  ]);
  H('past-relationships',[
    ['{A} opens up to {B} {loc} about {A.love}, and {B} responds with a story of {B.love}.','{A} and {B} talk {loc} about past relationships, with {A} describing {A.love}.']
  ]);
  H('insecurities',[
    ['{A} admits to {B} {loc} that {A.he} worries about {A.fear}, and {B} says the same.','{A} tells {B} {loc} about the fear of {A.fear}, and {B} says {B.he} is afraid of {B.fear}.'],
    ['{B} says it helps to know {A.he} is not alone.']
  ]);
  H('proud-and-regret',[
    ['{A} tells {B} {loc} that {A.he} is proud of {A.proud}, and also regrets {A.regret}.','{A} and {B} talk {loc} about what they are proud of and what they would do differently, and {B} says {B.he} regrets {B.regret}.']
  ]);
  H('hard-things',[
    ['{A} tells {B} {loc} about the hardest thing {A.he} has dealt with, and {B} listens without interrupting.','{A} opens up to {B} {loc} about {A.fear}, something {A.he} has not told anyone else in the house.'],
    ['{B} promises to keep it between them.']
  ]);
  H('embarrassing-circle',[
    ['{names} go around {loc} sharing their most embarrassing moments, with {A} telling the story of how {A.he} once {A.embar}.','A group of {countw} trades embarrassing stories {loc}, and {B} wins the night with the time {B.he} {B.embar}.']
  ]);
  H('truth-confessions',[
    ['{names} take turns {loc} making small confessions late at night, with {A} admitting {A.he} is afraid of {A.fear}.']
  ]);
  H('future-circle',[
    ['{names} talk {loc} about where they see themselves in five years, with {A} saying {A.he} wants to {A.dream}.']
  ]);
  H('superlatives',[
    ['{names} hand out superlatives {loc}, with {A} voted most likely to start a fight and {B} named best cook.','The house assigns superlatives {loc}, and the group argues over who gets "most likely to flip."']
  ]);
  H('movie-night',[
    ['{names} set up a movie night {loc} and spend more time arguing over what to watch than actually watching.']
  ]);
  H('game-night',[
    ['{names} play {game} {loc}, with {A} and {B} taking it far too seriously.']
  ]);
  H('birthday',[
    ['The house throws a surprise birthday party for {A} {loc}, with cake, decorations and a lot of singing.']
  ]);
  H('big-dinner',[
    ['{names} cook and eat a big group dinner {loc}, with {A} in charge of {food}.']
  ]);
  H('pool-party',[
    ['{names} take over {place} for a pool party, with {A} judging the cannonball contest.']
  ]);
  H('group-dance',[
    ['{names} start a dance party {loc}, and it goes on until everyone is worn out.']
  ]);
  H('storm-night',[
    ['{names} gather {loc} as a thunderstorm rolls in, and the mood turns quiet and a little spooky.']
  ]);
  H('workout-group',[
    ['{names} work out together {loc}, with {A} leading the routine and {B} complaining the whole way.']
  ]);
  H('wake-up-chaos',[
    ['The house wakes up slowly {loc}, with {names} stumbling around for {drink} and trading complaints about who kept them up.','{names} start the day {loc} with {food} and a lot of grumbling about the lack of sleep.']
  ]);
  H('karaoke',[
    ['{names} hold a karaoke night {loc}, with {A} belting out a ballad and {B} refusing to sing at all.']
  ]);
  H('truth-or-dare',[
    ['{names} play truth or dare {loc}, with {A} sharing a secret about {A.fear} and {B} taking a dare to show off {B.his} party trick.']
  ]);
  H('trivia-night',[
    ['{names} hold a house trivia night {loc}, with {A} winning on a technicality and {B} disputing every answer.']
  ]);
  H('food-ran-out',[
    ['{names} argue {loc} about the food running out, with {A} blaming whoever has been taking more than a fair share.']
  ]);
  H('lights-out',[
    ['{names} talk quietly {loc} after lights out, with {A} saying {A.he} cannot sleep.']
  ]);
  H('hot-tub-crowd',[
    ['{names} pile into {place} and spend the late hours talking about the week.']
  ]);
  H('sunday-brunch',[
    ['{names} make a big Sunday brunch {loc}, with {A} cooking {food} and the rest pitching in.']
  ]);
  H('hometown-stories',[
    ['{names} take turns {loc} describing where they grew up, with {A} describing {A.house} and {B} describing {B.house}.']
  ]);
  H('prank-war',[
    ['{names} start a prank war {loc}, with {A} masterminding the first strike.']
  ]);
  H('advice-circle',[
    ['{A} asks {rest} {loc} for advice about the game, and each of them gives a different answer.']
  ]);
  H('cheer-up-circle',[
    ['{rest} gather around {A} {loc} after a rough day, trying to cheer {A.him} up.','{A} has been quiet all day, so {rest} sit with {A.him} {loc} and try to lift {A.his} mood.']
  ]);

  /* ===== highlights: Summer of Temptation twists ===== */
  H('temp-optin-debate',[
    ['{names} debate {loc} whether to opt in to today\'s Temptation Competition: immunity is on the line, but whoever finishes last is forced on the block as a third nominee.','Ahead of the Temptation Competition, {names} talk it through {loc}, with {A} saying the risk of finishing last is too big and {B} arguing that a safe week is worth gambling for.'],
    ['{A} says {A.he} would rather sit it out and keep {A.his} name out of play, while {B} says anyone who stays out is leaving the week in {hoh}\'s hands.','{B} points out that anyone sitting out is also showing the HOH who is afraid of the block, and {A} admits {A.he} has not made up {A.his} mind.','They agree that nobody should commit until they hear who else is entering, since the last-place spot is only dangerous if the field is tough.']
  ],['{A} says it is a lot easier to be brave when {A.he} is not the one who might end up the third nominee.']);
  H('temp-optin-call',[
    ['As the deadline for the Temptation Competition approaches, {names} wait {loc} to see who is entering, with nerves running high on both sides of the decision.','{names} gather {loc} while the house works out who is entering the Temptation Competition, and a few of them drift in and out to talk privately.'],
    ['{A} says {tempn} HouseGuests have been asked so far, and the rest of the house is counting how many will volunteer.','{B} jokes that this is the one time being left out is good news, but the way {B.he} keeps checking the clock says otherwise.']
  ]);
  H('temp-hoh-plan',[
    ['After the Temptation Competition, {A} meets with {B} {loc} to plan around the result: {tempwin} has immunity and {temploser} is stuck as a nominee, which leaves only one nomination for {A} to decide.','{A} and {B} work through the fallout {loc}, with {A} saying {temploser} finishing last takes a name off {A.his} list and forces {A.him} to rethink the whole plan.'],
    ['{B} says the best use of the nomination is to put up someone who would make the third spot irrelevant, while {A} worries about making enemies.','{A} says {tempwin}\'s immunity means {A.he} has to pick a second target carefully, and wants to know who {B} would put up.']
  ]);
  H('hex-speculate',[
    ['{A} and {B} trade theories {loc} about the Halting Hex held by {hexh}, with {A} saying the holder must be thinking about whether to save someone this week, and {B} wondering who {hexh} would protect.','{A} and {B} go over the rules of the Hex {loc}: it is mandatory if {hexh} is nominated and expires in Week 6.'],
    ['{B} says using it would stop an eviction but also bring a double eviction later, a price that makes the holder less likely to use it than people think.','{A} says whoever puts up {hexh} would be taking a huge risk, and the two agree no one wants to be the person who finds out.']
  ],['{A} brings up {hexh} and the Hex again, saying the only people who should be afraid of it are the ones planning an eviction the holder would not like.']);
  H('hex-last-week',[
    ['With the Hex set to expire this week, {names} talk {loc} about whether {hexh} will finally use it, and what it would mean for the nominees if {hexh} does.','{names} spend a stretch {loc} on the expiring Hex, with {A} pointing out that this is the last chance for {hexh} to put it to use.'],
    ['{B} says the longer {hexh} sits on it, the more it looks like {hexh} is saving it for someone specific.']
  ]);
  H('battle-rumor',[
    ['{names} wonder {loc} whether there will be a way for an evicted HouseGuest to come back, and {A} says the Battle Back twist could make early evictions a much bigger risk.','{names} trade theories {loc} about a possible Battle Back, with {A} insisting a returning HouseGuest would walk in with a grudge.'],
    ['{B} says nobody knows the rules, so the safest thing is to be on good terms with whoever leaves.']
  ]);
  H('returnee-revenge',[
    ['{A} and {B} talk {loc} about {returnee}\'s return, with {A} saying {returnee} will come after whoever voted {returnee.out}.'.replace('{returnee.out}','{returnee} out'),'{A} and {B} try to work out who {returnee} blames for getting evicted and who {returnee} will go after first.'],
    ['{B} says the best approach is to get on {returnee}\'s good side before {returnee} makes a move.']
  ]);
  H('den-speculate',[
    ['{names} wonder {loc} what happened in the Den of Temptation and who has a new power, with {A} noticing who has been acting differently since morning.','{names} trade guesses {loc} about the Den of Temptation, and {A} says someone in the house is holding something and has not said a word.'],
    ['Nobody can prove anything, and the conversation ends with a list of people to watch.']
  ]);
  H('tree-speculate',[
    ['{names} talk {loc} about the Tree of Temptation and wonder who is holding a power this week, with {A} suspecting someone is staying quiet on purpose.','{names} go over who might have won something from the Tree {loc}, but nobody is willing to name a name.']
  ]);
  H('campaign-vote',[
    ['{A} makes a final push {loc} to {B} for the vote, saying {A.he} needs {B} to keep {A.him} in the house. {pledge}.','{A} sits down with {B} {loc} and asks for {B}\'s vote outright. {pledge}.'],
    ['{A} leaves the conversation without a clear commitment either way.']
  ],['{A} asks {B} once more whether the vote is settled, and {B} says it is.']);
  H('alliance-hoh',[
    ['{A} meets with {rest} of {ally} in the HOH room to talk through the nominations, saying {hn1} and {hn2} are the targets, and asking for any pushback.','{A} brings {ally} up to the HOH room to run the week\'s plan past them.'],
    ['{B} says the group should expect everyone to campaign this week, and {A} agrees to stay quiet until the ceremony.']
  ]);
  H('target-whisper',[
    ['{A} whispers to {B} {loc} that {X} is the person {A.he} wants out next, saying {X} is a bigger threat than anyone realizes.','{A} confides in {B} {loc} that {X} has been on {A.his} mind as a target for days.'],
    ['{B} says the time to move on {X} is when {X} is not in a position to fight back.']
  ]);
  H('curse-cam',[
    ['{A} tells the cameras about the curse that came with someone else taking the Pendant: {A.he} has to volunteer as a third nominee within three weeks, and {A.he} still does not know who is responsible.','{A} says {A.he} has been trying to act normal since learning about the curse, but knowing a nomination is coming sooner or later is wearing {A.him} down.']
  ]);
  H('hex-cam',[
    ['{A} tells the cameras about holding the Halting Hex on eviction day and how heavy the decision feels.']
  ]);

  /* ===== highlights: richer cam and campaign reports (later definitions replace earlier ones) ===== */
  H('cam-hoh-post',[
    ['{A} tells the cameras {A.he} nominated {n1} and {n2} because {A.he} believes the two of them are the easiest way to keep the house numbers where {A.he} wants them, and that the real work starts at the veto.','{A} goes over the nominations {loc}, saying {n1} was the plan all week and {n2} was the name {A.he} could defend to the house.','{A} says {A.he} feels the weight of the nominations on {n1} and {n2}, and that {A.he} will be watching who goes to {n1} and {n2} with a campaign pitch.']
  ]);
  H('cam-nominee',[
    ['{A} tells the cameras being on the block feels lonely, and that {A.he} plans to win the veto rather than rely on anyone\'s promises.','{A} says {loc} that {A.he} thought {A.he} was safer than this, and that the next few days are about finding out who is really a friend.','{A} describes the nomination as a wake-up call, and says {A.he} intends to campaign to the whole house instead of just a few people.']
  ]);
  H('cam-temp',[
    ['{A} tells the cameras finishing last in the Temptation Competition was a disaster, saying {A.he} is now the third nominee and has no choice but to win the veto.','{A} says {loc} that {A.he} entered the Temptation Competition hoping for immunity and ended up with a nomination instead, and that {A.he} blames the twist more than the competition.']
  ]);
  H('cam-eviction-nerves',[
    ['{A} tells the cameras {A.he} cannot eat on eviction day, and that no matter what {A.he} hears, {A.he} has learned not to trust it until the votes are read.','{A} says {loc} that the morning of the vote is the longest part of the week, and that {A.he} has gone back over every promise {A.he} was given.']
  ]);
  H('den-cam',[
    ['{A} tells the cameras about the Den of Temptation, saying the choice {A.he} made came with a price and that {A.he} has not decided who to trust with it.']
  ]);
  H('tree-cam',[
    ['{A} tells the cameras what {A.he} took from the Tree of Temptation, and that {A.he} intends to keep it secret as long as it is useful.']
  ]);
  H('firstpress-cam',[
    ['{A} tells the cameras {A.he} took the $25,000, and that keeping the money while making the first HOH decision is a lot to carry into the week.']
  ]);
  H('returnee-cam',[
    ['{A} tells the cameras returning to the house changes everything about {A.his} game, and that {A.he} knows exactly who voted {A.him} out.']
  ]);
  H('cam-strategy',[
    ['{A} lays out the state of the game for the cameras: {A.he} has a few people {A.he} trusts, a few {A.he} cannot read, and a name {A.he} wants gone first.','{A} tells the cameras {A.he} needs to decide between loyalty and a bigger move, and that {A.he} will make the call by the end of the week.','{A} says {A.he} thinks the house is more divided than it looks, and that the next HOH could reshuffle every alliance.']
  ]);
  H('cam-mood',[
    ['{A} tells the cameras {A.he} is having a rough day, mostly because {A.he} misses {A.sib} and wants a familiar voice.','{A} sits {loc} and tells the cameras how tiring it is to be "on" every hour, and that thinking about {A.proud} is what keeps {A.him} going.','{A} says to the cameras the best part of the day was a conversation that had nothing to do with the game.']
  ]);
  H('cam-paranoid',[
    ['{A} tells the cameras people keep ending conversations when {A.he} walks in, and that {A.he} cannot tell whether it is nerves or something real.','{A} says {loc} that something feels off, and lists {gripe2} as the thing {A.he} cannot shake.']
  ]);

  /* ---------- the daily schedule (BBT) ---------- */
  const W0={social:3,fun:2,gossip:2,strategy:2,emotional:1.7,alliance:2.6,flirt:1.5,cam:.8,drama:1,personal:4.8,react:0};
  const DAYCFG={
    // Thursday night: the live eviction and the HOH competition are over; the feeds come back late in the evening.
    'Thursday':{start:T(21,25),end:T(27,0),n:[13,17],w:{social:3,fun:2,gossip:2,strategy:1.5,emotional:1.7,alliance:3.12,flirt:1.5,cam:.8,drama:.7,personal:5.2},
      fixed:[[T(21,40),['hoh-celebrates']],[T(22,0),['prev-evict-react']],[T(22,25),['new-hoh-reaction']],[T(22,50),['entry-newbie','returnee-back']],[T(23,15),['bracelet-chat','hex-aftermath']],[T(23,40),['vote-confront','vote-thanks']],[T(24,5),['returnee-cam','firstpress-cam']],[T(24,30),['hoh-safe-friend']],[T(25,0),['alliance-hoh']],[T(25,40),['hoh-cam-pre']]],
      downs:[[T(18,30),T(21,20),'Head of Household Competition']]},
    // Friday: Den / Tree reveals and Temptation Competition (weeks 5-7) in the afternoon, nominations at night.
    'Friday':{start:T(10,0),end:T(27,0),n:[26,32],w:{strategy:3,social:2,gossip:2,drama:2,emotional:2,cam:1.1,alliance:3.12,fun:1,flirt:1.5,personal:3.8},
      fixed:[[T(10,4),['wake-up-chaos','breakfast']],[T(10,25),['hoh-room-plan']],[T(10,40),['den-cam']],[T(10,55),['curse-cam']],[T(11,10),['tree-cam']],[T(11,25),['pre-noms-worry']],[T(11,50),['temp-optin-debate']],[T(12,40),['noms-speculate']],[T(13,35),['temp-optin-call']],[T(17,5),['temp-react']],[T(17,30),['cam-temp']],[T(17,55),['temp-hoh-plan']],[T(20,40),['hoh-explains','nominee-blowup']],[T(21,0),['nominee-reacts']],[T(21,25),['cam-hoh-post']],[T(21,50),['self-evict-react']],[T(22,20),['cam-nominee']],[T(22,45),['nominees-together']],[T(23,30),['alliance-protect']],[T(24,15),['alliance-hoh-friction']]],
      downs:[[T(14,10),T(16,40),'Temptation Competition','tempcomp'],[T(19,35),T(20,15),'Nomination Ceremony']]},
    // Saturday: Veto players are drawn in the afternoon; the Veto competition is played at night.
    'Saturday':{start:T(10,5),end:T(27,0),n:[26,32],w:{social:3,strategy:2.5,fun:2,gossip:2,emotional:1.5,cam:.8,alliance:2.6,flirt:1.5,drama:1,personal:5.2},
      fixed:[[T(10,10),['wake-up-chaos','breakfast']],[T(10,50),['veto-day-morning']],[T(12,0),['house-nom-reaction']],[T(15,50),['veto-pre']],[T(16,40),['veto-day-ready']],[T(22,25),['pov-cam']],[T(22,50),['nominee-asks-pov']],[T(23,40),['pov-hoh-negotiate']]],
      downs:[[T(15,0),T(15,30),'Power of Veto Player Selection'],[T(19,30),T(22,0),'Power of Veto Competition','pov']]},
    'Sunday':{start:T(10,20),end:T(27,0),n:[24,30],w:{strategy:2.5,social:2.5,gossip:2,emotional:1.5,drama:1.5,alliance:3.9,cam:.8,flirt:1.5,fun:1.5,personal:5.7},
      fixed:[[T(10,24),['sunday-brunch','wake-up-chaos','breakfast']],[T(11,10),['nominee-asks-pov']],[T(12,40),['pov-hoh-negotiate']],[T(15,0),['pov-cam']],[T(17,45),['campaign-early']],[T(19,30),['alliance-meet']],[T(21,0),['nominees-together']]]},
    'Monday':{start:T(10,0),end:T(27,0),n:[24,30],w:{strategy:3,social:2,gossip:2,drama:1.5,emotional:1.5,alliance:3.9,cam:.8,flirt:1.5,fun:1,personal:4.3},
      fixed:[[T(10,4),['wake-up-chaos','breakfast']],[T(10,35),['nominee-asks-pov']],[T(11,55),['pov-cam']],[T(16,10),['post-ceremony']],[T(16,45),['repl-reacts']],[T(17,50),['campaign-early']],[T(20,10),['alliance-meet']]],
      downs:[[T(14,30),T(15,35),'Veto Ceremony']]},
    'Tuesday':{start:T(10,15),end:T(27,0),n:[24,30],w:{strategy:3,social:2,gossip:2,drama:1.5,emotional:1.5,alliance:3.9,cam:.8,flirt:1.5,fun:1,personal:4.3},
      fixed:[[T(10,19),['wake-up-chaos','breakfast']],[T(11,10),['campaign-vote']],[T(14,0),['vote-count']],[T(17,30),['campaign-vote']],[T(20,0),['alliance-meet']]]},
    'Wednesday':{start:T(10,0),end:T(27,0),n:[26,32],w:{strategy:3,social:2,gossip:2,drama:1.5,emotional:2,alliance:3.9,cam:.8,flirt:1.5,fun:1,personal:4.3},
      fixed:[[T(10,4),['wake-up-chaos','breakfast']],[T(10,50),['campaign-vote']],[T(13,30),['vote-count']],[T(16,0),['vote-intent']],[T(19,0),['campaign-vote']]]},
    'Thursday-pre-eviction':{start:T(9,50),end:T(16,40),n:[18,22],w:{strategy:3,social:2,emotional:2,gossip:1.5,cam:1.1,alliance:3.9,drama:1,flirt:1,fun:1,personal:3.4},
      fixed:[[T(9,54),['wake-up-chaos','breakfast']],[T(10,30),['campaign-vote']],[T(11,0),['vote-intent']],[T(11,30),['cam-eviction-nerves']],[T(12,0),['hex-cam']],[T(12,40),['vote-count']],[T(14,15),['eviction-eve-chatter']]],
      downs:[[T(16,50),T(18,0),'Live Eviction']]}
  };
  function inDown(cfg,m){return (cfg.downs||[]).some(d=>m>=d[0]-4&&m<=d[1]+2);}
  const kindOut=sc=>sc.kind==='cam'?'cam-talk':sc.kind;
  const CAP3=['alliance-hang','alliance-big-meeting','bloc-meeting','campaign-vote','nominee-asks-pov','pov-cam','vote-count','vote-intent','campaign-early','alliance-meet','nominee-reacts','hoh-explains'];
  // How many people are in a feed entry: a real mix of private talks, small groups and whole-house moments.
  // Group sizes follow the real feeds: mostly pairs and trios, regular foursomes, some 5-6 person
  // circles and an occasional "most of the house" moment. As the house shrinks, groups shrink with it.
  function sizeClassesFor(n){
    const big=Math.max(5,Math.ceil(n*.65));
    let spec;
    if(n>=14)spec=[[.27,2,2],[.25,3,3],[.18,4,4],[.10,5,5],[.07,6,6],[.06,7,Math.max(7,big-1)],[.07,big,n]];
    else if(n>=10)spec=[[.33,2,2],[.27,3,3],[.19,4,4],[.11,5,5],[.05,6,Math.max(6,big-1)],[.05,big,n]];
    else if(n>=7)spec=[[.40,2,2],[.31,3,3],[.17,4,4],[.07,5,5],[.05,big,n]];
    else spec=[[.52,2,2],[.33,3,3],[.15,4,Math.min(4,n)]];
    const out=[];spec.forEach((x,i)=>{if(x[1]<=n&&x[2]>=x[1]&&!(i>0&&x[1]<=out[out.length-1][3]))out.push([i,x[0],x[1],Math.min(x[2],n)]);});
    return out;
  }
  const PAIR_FIXED_SHARE_GROUP=.4;
  const overlaps=(sc,cls)=>{const [a,b]=sizeOf(sc);return a<=cls[3]&&b>=cls[2];};
  function drawClass(c,noPair){const ok=sizeClassesFor(c.count).filter(k=>!(noPair&&k[2]<3));return wpick(ok,k=>k[1]);}

  function placeScene(c,candidates,U,W){
    const pool=candidates.filter(sc=>ready(c,sc)&&!(W.dayUsed&&W.dayUsed[sc.id])&&(W.used[sc.id]||0)<(CAP3.includes(sc.family)?3:2));
    const order=[];let rest=pool.slice();
    while(rest.length){const sc=wpick(rest,x=>1/Math.pow(1+(U.fam[x.family]||0)*.55,1.5)/(1+(W.used[x.id]||0)*3));order.push(sc);rest=rest.filter(x=>x!==sc);}
    for(const sc of order){
      for(let k=0;k<5;k++){
        const P=choose(c,sc,U);if(!P)continue;
        const extra=extraTokens(c,sc,P);if(!extra)continue;
        const r=runScene(c,sc,P,extra);if(!r)continue;
        return {sc,P,r,thread:P._thread||null};
      }
    }
    return null;
  }
  function recordUse(U,W,c,hit){
    const {sc,P}=hit;
    [sc,...((hit.r&&hit.r.chained)||[])].forEach(x=>{U.scene[x.id]=(U.scene[x.id]||0)+1;U.fam[x.family]=(U.fam[x.family]||0)+1;W.used[x.id]=(W.used[x.id]||0)+1;W.dayUsed[x.id]=1;});
    const ppl=P.list||[];
    ppl.forEach(p=>{U.app[p.id]=(U.app[p.id]||0)+1;U.total[p.id]=(U.total[p.id]||0)+1;});
    if(ppl.length===2)U.pairs[pairKey(ppl[0],ppl[1])]=(U.pairs[pairKey(ppl[0],ppl[1])]||0)+1;
    else if(P.A&&P.B)U.pairs[pairKey(P.A,P.B)]=(U.pairs[pairKey(P.A,P.B)]||0)+1;
    if(P.alliance)U.alliance[P.alliance.id]=(U.alliance[P.alliance.id]||0)+1;
    noteScene(U,c,hit);
  }
  function itemFrom(minute,hit,text){
    const ppl=hit.P.list||[];
    const loc=hit.sc.kind==='cam'?`${hit.r.loc} — Cam talk`:hit.r.loc;
    return {time:timeLabel(minute),minute,text,participants:ppl.map(p=>p.id),kind:kindOut(hit.sc),location:loc};
  }
  function marker(minute,text,people){return {time:timeLabel(minute),minute,text,participants:(people||[]).filter(Boolean).map(p=>p.id),kind:'feed-break'};}

  /* ---------- per-season variety: a house culture and small everyday moments that differ on every new run ---------- */
  const VAR={
    dish:['grilled cheese','pasta with far too much garlic','breakfast burritos','pancakes in questionable shapes','loaded nachos','egg fried rice','quesadillas','French toast','a huge pot of chili','tacos','pesto pasta','homemade pizza','a stir fry','mac and cheese with sliced hot dogs','baked potatoes','a mystery casserole','scrambled eggs for twelve','garlic bread','veggie omelets','ramen with everything in the fridge'],
    game:['hearts','spades','Uno','Scrabble','Jenga','charades','Connect Four','rummy','dominoes','Pictionary','trivia','Taboo','slapjack','cornhole','ping pong','darts','rock paper scissors tournaments','twenty questions','chess','checkers'],
    song:['an old-school slow jam','a one-hit wonder from middle school','a power ballad','a country song nobody admits to knowing','a boy band classic','a disco track','the theme song of a kids cartoon','a song from a road trip years ago','a rap verse they all know by heart','a musical showtune'],
    show:['a reality dating show','a cooking competition','a true-crime podcast','an old sitcom','a nature documentary','a superhero movie','a Saturday morning cartoon','a talent show','a spy thriller','a horror movie','a game show','a teen drama'],
    topic:['the best road trip they have ever taken','the weirdest job they ever had','a family holiday tradition','the worst haircut of their life','their dream house','what they would do with the prize money','a childhood pet','their favorite kind of weather','what they miss most about home','a talent nobody back home knows about','the worst date they have ever been on','a strange thing they were afraid of as a kid','the first concert they went to','a food they refuse to eat','a childhood nickname that never went away','how they would spend a perfect Sunday'],
    mishap:['the blender lid flies off and covers half the counter','the smoke alarm goes off for no reason','the toaster burns four slices in a row','the pool net floats away','a carton of eggs slides off the counter','the microwave beeps nonstop until somebody gives in','a cabinet door comes off in somebody\'s hand','the ice machine jams','a pot boils over onto the stove','the backyard sprinkler turns on at the wrong moment','the remote control disappears for an hour','the dishwasher makes a noise nobody can explain'],
    chore:['washing the dishes','doing the laundry','scrubbing the bathroom','mopping the kitchen floor','taking out the recycling','cleaning out the fridge','wiping down the backyard furniture','taking out the trash','vacuuming the couch cushions','reorganizing the pantry'],
    joke:['the haunted blender','the sock that lives on the stairs','the loudest ice machine in America','the mystery stain on the couch','the pool noodle that has seen things','the sad lone grape in the fridge','the cabinet that never closes','the toaster with a personality','the fridge door that hums','the broken lamp nobody will admit to breaking'],
    ritual:['card game','stretch circle','hallway dance break','taco night','coffee at sunrise','lap around the backyard','recap in the kitchen'],
    nick:['Captain Snack','Chef Chaos','the Mayor','Coach','Professor','the Night Owl','Sunshine','Cardio King','the Sleepwalker','Spreadsheet','Dr. Dishes','the Referee'],
    skill:['juggle three oranges','whistle with two fingers','do a cartwheel','moonwalk','crack an egg one-handed','do a perfect cannonball','spin a basketball on a finger','roll their tongue','solve a Rubik\'s cube','flip a pancake','do a handstand against the wall','balance a spoon on their nose'],
    result:['mixed results','a lot of laughing','one very close call','a small round of applause','a bruised ego','nobody keeping a straight face','a new house record'],
    room:['in the kitchen','in the living room','by the pool','in the backyard','on the patio','at the dining table','in the bedroom','in the gym','on the couch','in the hammock area','in the lounge chairs']
  };
  const vpick=k=>pick(VAR[k]);
  function cultureFor(s){
    s.__culture=s.__culture||{};
    const C=s.__culture;
    if(!C.joke){C.joke=vpick('joke');C.ritual=vpick('ritual');C.game=vpick('game');C.show=vpick('show');C.nicks={};C.food={};C.skill={};
      s.houseguests.forEach(h=>{C.nicks[h.id]=chance(.4)?vpick('nick'):null;C.food[h.id]=vpick('dish');C.skill[h.id]=vpick('skill');});}
    return C;
  }
  function gp(p){const g=String(p&&p.gender||'').toLowerCase();if(g.startsWith('m'))return {he:'he',his:'his',him:'him',self:'himself'};if(g.startsWith('f')||g==='w')return {he:'she',his:'her',him:'her',self:'herself'};return {he:'they',his:'their',him:'them',self:'themselves'};}
  const EXTRA1=[
    (a,C)=>`${a.n} spends a while ${vpick('room')} trying to ${C.skill[a.p.id]}, with ${vpick('result')}.`,
    (a,C)=>`${a.n} decides to cook ${C.food[a.p.id]} in the kitchen, and the smell pulls half the house toward the kitchen.`,
    (a,C)=>`${a.n} hums ${vpick('song')} ${vpick('room')} without noticing anyone else can hear it.`,
    (a,C)=>`${a.n} stares at the ${pick(['ceiling','pantry shelves','backyard fence','fridge'])} for a long time, then goes to get a snack and forgets why ${gp(a.p).he} came in.`,
    (a,C)=>`${a.n} takes on ${vpick('chore')} alone and refuses all offers of help.`,
    (a,C)=>`${a.n} talks to the cameras about ${vpick('topic')}, then laughs at ${gp(a.p).self} for rambling.`,
    (a,C)=>`${a.n} reads a note taped inside the pantry door about ${C.joke}, shakes ${gp(a.p).his} head and goes back to making lunch.`,
    (a,C)=>`${a.n} does a slow workout ${vpick('room')} and counts out loud so everyone knows how hard it is.`,
    (a,C)=>`${a.n} sits ${vpick('room')} with a book for nearly an hour and tells anyone who walks past that this is the quietest ${gp(a.p).he} has been all week.`,
    (a,C)=>`${vpick('mishap')} while ${a.n} is standing right there, and ${a.n} pretends it was planned.`
  ];
  const EXTRA2=[
    (a,b,C)=>`${a.n} and ${b.n} play ${vpick('game')} ${vpick('room')} for money that does not exist, and the trash talk gets louder every round.`,
    (a,b,C)=>`${a.n} makes ${C.food[a.p.id]} for ${b.n} in the kitchen, and ${b.n} rates it out of ten with no mercy.`,
    (a,b,C)=>`${a.n} and ${b.n} swap stories about ${vpick('topic')} ${vpick('room')}, and neither one can stop laughing.`,
    (a,b,C)=>`${a.n} and ${b.n} argue about ${vpick('show')} ${vpick('room')}, each sure the other one has it all wrong.`,
    (a,b,C)=>`${a.n} tries to teach ${b.n} how to ${C.skill[a.p.id]} ${vpick('room')}, and it ends with ${vpick('result')}.`,
    (a,b,C)=>`${a.n} and ${b.n} split up ${vpick('chore')} between them and bicker over who got the worse half.`,
    (a,b,C)=>`${vpick('mishap')} and ${a.n} and ${b.n} spend ten minutes trying to fix it before giving up and blaming ${C.joke}.`,
    (a,b,C)=>`${a.n} and ${b.n} put on ${vpick('song')} ${vpick('room')} and sing every word, badly and with feeling.`,
    (a,b,C)=>`${a.n} and ${b.n} stay up talking ${vpick('room')} about ${vpick('topic')}, long after the others have drifted off.`,
    (a,b,C)=>`${a.n} dares ${b.n} to ${C.skill[b.p.id]} in front of the cameras, and ${b.n} actually tries it.`,
    (a,b,C)=>`${a.n} and ${b.n} rewatch the same moment of ${C.show} in their heads and quote it back and forth ${vpick('room')} until somebody tells them to stop.`,
    (a,b,C)=>`${a.n} and ${b.n} lie out ${vpick('room')} naming every kind of food they will eat first when they get out.`
  ];
  const EXTRA3=[
    (a,b,c,C)=>`${a.n}, ${b.n} and ${c.n} start a game of ${vpick('game')} ${vpick('room')}, and within minutes it has rules nobody can agree on.`,
    (a,b,c,C)=>`${a.n}, ${b.n} and ${c.n} cook ${C.food[a.p.id]} together in the kitchen and argue the whole time about who is in charge.`,
    (a,b,c,C)=>`${a.n}, ${b.n} and ${c.n} take turns telling stories about ${vpick('topic')}, and ${c.n} ends up with the winning one.`,
    (a,b,c,C)=>`${a.n}, ${b.n} and ${c.n} do the nightly ${C.ritual} ${vpick('room')}, and ${b.n} is the only one taking it seriously.`,
    (a,b,c,C)=>`${vpick('mishap')}, and ${a.n}, ${b.n} and ${c.n} all blame ${C.joke} at the same time.`,
    (a,b,c,C)=>`${a.n}, ${b.n} and ${c.n} lie around ${vpick('room')} ranking ${pick(['every cereal','every pizza topping','every road trip snack','the best sandwiches','the worst household chores'])} from best to worst, and nobody agrees on anything.`
  ];
  function extrasFor(s,items,day,active,count){
    const C=cultureFor(s),out=[];
    const act=active.filter(h=>h&&h.id);if(act.length<2)return out;
    const dn=items.filter(i=>i.kind==='feed-break').sort((x,y)=>x.minute-y.minute);const wins=[];let d0=null;dn.forEach(i=>{if(/DOWN/.test(i.text))d0=i.minute;else if(/BACK UP/.test(i.text)&&d0!==null){wins.push([d0,i.minute]);d0=null;}});
    const taken=items.map(i=>i.minute);
    for(let k=0;k<count;k++){
      let m=null;
      for(let t=0;t<40;t++){const x=T(10,30)+Math.floor(Math.random()*(T(24,10)-T(10,30)));
        if(taken.every(y=>Math.abs(y-x)>=12)&&!wins.some(w=>x>=w[0]-8&&x<=w[1]+8)){m=x;break;}}
      if(m===null)continue;taken.push(m);
      const sz=chance(.35)?1:chance(.7)?2:3;
      const ppl=shuffle(act).slice(0,sz).map(p=>({p,n:nick(p)}));
      let text;
      if(sz===1)text=pick(EXTRA1)(ppl[0],C);else if(sz===2)text=pick(EXTRA2)(ppl[0],ppl[1],C);else if(ppl.length>=3)text=pick(EXTRA3)(ppl[0],ppl[1],ppl[2],C);else continue;
      text=text.charAt(0).toUpperCase()+text.slice(1);
      const nn=C.nicks[ppl[0].p.id];if(nn&&chance(.3))text+=` By now the others have taken to calling ${ppl[0].n} ${nn}.`;
      out.push({time:timeLabel(m),minute:m,text,participants:ppl.map(x=>x.p.id),kind:pick(['social','fun','social']),location:'Around the house'});
    }
    return out;
  }

  function generateDay(s,W,anchor,day,U,wants){
    const cfg=DAYCFG[day];if(!cfg)return [];
    newDay(U);
    const items=[],mk=m=>{const c=makeCtx(s,W,anchor,day,m);c._U=U;c._W=W;c._abs=U.dayN*1440+m;return c;};
    U.app={};W.dayUsed={};
    // Feed-down cards: competitions and ceremonies pull the feeds, as on the real feeds.
    (cfg.downs||[]).forEach(d=>{
      if(d[3]==='tempcomp'&&!W.tempComp)return;
      if(d[2]==='Veto Ceremony'&&!W.veto)return;
      if(d[2]==='Live Eviction'&&!W.evict&&!W.hex)return;
      const ppl=d[3]==='pov'?(W.povPick?.povPlayers||[]).map(id=>s.houseguests.find(h=>h.id===id)):[];
      items.push(marker(d[0],`FEEDS DOWN — ${d[2]}`,ppl));
      if(d[2]!=='Live Eviction')items.push(marker(d[1],'FEEDS BACK UP',ppl));
    });
    const usedMin=new Set(items.map(i=>i.minute));
    // Plan the whole day first, then play it in clock order so every conversation can build on the earlier ones.
    const slots=[];
    cfg.fixed.forEach(([m,ids])=>{
      if(inDown(cfg,m)||chance(.08))return;
      const minute=m+Math.floor(Math.random()*9)-4;slots.push({minute,ids});usedMin.add(minute);
    });
    const reserved=new Set(cfg.fixed.flatMap(x=>x[1]));
    const target=cfg.n[0]+Math.floor(Math.random()*(cfg.n[1]-cfg.n[0]+1))+(mk(cfg.start).count>=12?1:0);
    let guard=0;
    while(slots.length<target&&guard++<300){
      const minute=cfg.start+Math.floor(Math.random()*(cfg.end-cfg.start));
      if(inDown(cfg,minute)||[...usedMin].some(m=>Math.abs(m-minute)<12))continue;
      if(wants.lateNight&&minute<T(22)&&chance(.3))continue;
      slots.push({minute,fill:true});usedMin.add(minute);
    }
    slots.sort((a,b)=>a.minute-b.minute);
    const w=Object.assign({},W0,cfg.w);
    w.personal*=.45;w.flirt*=.7;
    if(wants.strategy)w.strategy*=1.6;
    if(wants.casual){w.social*=1.6;w.fun*=1.4;w.emotional*=1.3;w.personal*=1.5;}
    if(wants.drama){w.drama*=2;w.gossip*=1.4;}
    if(wants.campaign&&['Sunday','Monday','Tuesday','Wednesday','Thursday-pre-eviction'].includes(day))w.strategy*=1.4;
    let prevCats=[];
    const put=(minute,hit,c)=>{items.push(itemFrom(minute,hit,composeHL(c,hit)));recordUse(U,W,c,hit);};
    const fillSlot=(minute,c,noPair)=>{
      const cls=drawClass(c,noPair);c._cls=cls;
      const cats=Object.keys(w).filter(k=>w[k]>0&&!(prevCats.length>=2&&prevCats[0]===k&&prevCats[1]===k));
      const order=[];let rest=cats.slice();
      const supply={};
      SCENES.forEach(x=>{if(!reserved.has(x.family)&&(x.kind==='cam'||x.kind==='alliance'||overlaps(x,cls))&&!W.dayUsed[x.id]&&ready(c,x))supply[x.kind]=(supply[x.kind]||0)+1;});
      while(rest.length){const k=wpick(rest,x=>w[x]*Math.min(1,(supply[x]||0)/(x==='alliance'?2:6))*(late(c)&&(x==='emotional'||x==='personal')?1.6:1)+1e-4);order.push(k);rest=rest.filter(x=>x!==k);}
      for(const filterSize of [true,false]){
        for(const k of order){
          const pool=SCENES.filter(x=>x.kind===k&&!reserved.has(x.family)&&(!filterSize||k==='cam'||k==='alliance'||overlaps(x,cls)));
          const hit=placeScene(c,pool,U,W);
          if(hit){put(minute,hit,c);prevCats=[hit.sc.kind,...prevCats].slice(0,2);return true;}
        }
      }
      return false;
    };
    slots.forEach(sl=>{
      const c=mk(sl.minute);
      if(!sl.fill){
        // Many scheduled beats (campaigns, counts) play as group conversations instead of always being one-on-ones.
        if(chance(PAIR_FIXED_SHARE_GROUP)&&fillSlot(sl.minute,c,true))return;
        let done=false;
        for(const id of sl.ids){
          const fam=SCENES.filter(x=>x.family===id);if(!fam.length)continue;
          const hit=placeScene(c,fam,U,W);
          if(hit){put(sl.minute,hit,c);done=true;break;}
        }
        if(!done&&sl.ids.some(id=>SCENES.some(x=>x.family===id&&ready(c,x))))fillSlot(sl.minute,c);
        return;
      }
      fillSlot(sl.minute,c);
    });
    try{const act=(mk(day==='Thursday'?T(23):T(14)).active||[]);items.push(...extrasFor(s,items,day,act,Math.max(2,Math.min(6,Math.round(act.length/3)))));}catch(e){}
    const bed=bedtimeItem(s,items,cfg,day);if(bed)items.push(bed);
    items.forEach(it=>{it.text=it.text.replace(/\b(in|at|on|by) (the [A-Za-z' —-]+?) \1 \2\b/g,'$1 $2');});
    return items.filter(it=>!/[{}]|undefined|\bnull\b/.test(it.text)).sort((a,b)=>a.minute-b.minute);
  }

  // The last entry of a full day: the house goes to bed, except for whoever was still talking.
  const BED_DOING={strategy:'still going over the numbers',alliance:'still going over the numbers',personal:'still talking quietly',emotional:'still talking quietly',social:'finishing a late snack and talking about nothing in particular',gossip:'still whispering about the rest of the house',drama:'still stewing over the day',flirt:'not ready to say goodnight',cam:'having the last word with the cameras',fun:'still goofing around',react:'still talking over the day'};
  function bedtimeItem(s,items,cfg,day){
    if(cfg.end<T(26))return null;
    const real=items.filter(i=>i.kind&&i.kind!=='feed-break'&&i.kind!=='bedtime'&&i.minute>=T(24));
    const last=real[real.length-1];
    const minute=Math.min(cfg.end-2,Math.max(last?last.minute+14:T(26),T(26,20)))+Math.floor(Math.random()*8);
    if(!last||!(last.participants||[]).length)return {time:timeLabel(minute),minute,text:'The lights are out and the house is quiet. Nearly everyone has gone to bed.',participants:[],kind:'bedtime',location:'Bedroom'};
    const ppl=last.participants.map(id=>s.houseguests.find(h=>h.id===id)).filter(Boolean).slice(0,3).map(nick);
    const doing=BED_DOING[last.kind==='cam-talk'?'cam':last.kind]||'still talking';
    const where=/Cam talk/.test(last.location||'')?'':` ${locIn((last.location||'').replace(/ — Cam talk/,''))}`;
    const phr=pick([
      `Most of the house is asleep. ${joinNames(ppl)} ${ppl.length>1?'are':'is'} the last ${ppl.length>1?'ones':'one'} awake${where}, ${doing}.`,
      `The house is finally quiet. Just about everyone is in bed, with ${joinNames(ppl)} ${ppl.length>1?'staying':'staying'} up${where}, ${doing}.`
    ]);
    return {time:timeLabel(minute),minute,text:phr,participants:last.participants.slice(0,3),kind:'bedtime',location:(last.location||'Bedroom').replace(/ — Cam talk/,'')};
  }
  function dailyRecord(s,W,U,wants,week,day,anchor){
    const items=generateDay(s,W,anchor,day,U,wants);
    const displayDay=day==='Thursday-pre-eviction'?'Thursday — Eviction Day':day==='Thursday'?'Thursday Night':day;
    const context=contextLines(s);
    return {week,phase:'live-feeds',type:'live-feed-day',day,title:`Live Feeds — ${displayDay}`,snapshot:anchor?.snapshot?JSON.parse(JSON.stringify(anchor.snapshot)):null,lines:[],data:{day:displayDay,feedItems:items,participants:[...new Set(items.flatMap(x=>x.participants||[]))],contextNotes:context}};
  }

  LiveFeeds.addToSeason=function(s){
    if(!s?.season?.liveFeedsEnabled){s.liveFeeds={enabled:false,version:2};return s;}
    if(!Array.isArray(s.history)||s.history.some(e=>e.type==='live-feed-day'))return s;
    const original=s.history.slice(),out=[];
    const U={s,fam:{},scene:{},total:{},pairs:{},alliance:{},app:{},alt:{},bond:{},threads:[],dayN:0};
    const wants=feedWants(s);
    const weeks=[...new Set(original.map(e=>e.week).filter(w=>typeof w==='number'&&w>=1))].sort((a,b)=>a-b);
    const opening=original.filter(e=>e.week===0),finale=original.filter(e=>e.week==='Final');
    opening.forEach(e=>out.push(e));
    weeks.forEach(week=>{
      const evs=original.filter(e=>e.week===week);
      const hoh=evs.find(e=>e.type==='hoh');
      const noms=evs.find(e=>e.type==='nominations');
      const picked=evs.find(e=>e.type==='pov-players');
      const pov=evs.find(e=>e.type==='pov');
      const veto=evs.find(e=>e.type==='veto-ceremony');
      const W=buildWeek(s,week,evs,original);W.used={};W.dayUsed={};
      const rec=(day,anchor)=>dailyRecord(s,W,U,wants,week,day,anchor);
      let thursdayAdded=false,fridayAdded=false,saturdayAdded=false,postVetoDaysAdded=false;
      evs.forEach(e=>{
        out.push(e);
        if(e===hoh&&!thursdayAdded){out.push(rec('Thursday',hoh));thursdayAdded=true;}
        if(e===noms&&!fridayAdded){out.push(rec('Friday',noms));fridayAdded=true;}
        if(e===pov&&!saturdayAdded){out.push(rec('Saturday',pov));out.push(rec('Sunday',pov));saturdayAdded=true;}
        if(e===veto&&!postVetoDaysAdded){['Monday','Tuesday','Wednesday','Thursday-pre-eviction'].forEach(day=>out.push(rec(day,veto)));postVetoDaysAdded=true;}
      });
      const anchor=pov||picked||noms||hoh;
      if(!saturdayAdded&&anchor){out.push(rec('Saturday',anchor));out.push(rec('Sunday',anchor));}
      if(!postVetoDaysAdded&&anchor){['Monday','Tuesday','Wednesday','Thursday-pre-eviction'].forEach(day=>out.push(rec(day,anchor)));}
    });
    finale.forEach(e=>out.push(e));
    s.history=out;
    s.history.forEach((e,i)=>e.id=i+1);
    const relationshipChanges=applyFeedback(s,U);
    s.liveFeeds={enabled:true,weekModel:'Thursday-to-Thursday',timezone:'BBT',dailyPageMode:true,version:2,relationshipsApplied:true,relationshipChanges};
    return s;
  };
  window.LiveFeeds=LiveFeeds;
})();
