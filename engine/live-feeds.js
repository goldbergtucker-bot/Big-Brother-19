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
    return cache[p.id]={voice,interests};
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
    loud:{pre:['Dude,','Bro,','Oh my god,'],post:[]},
    sarcastic:{pre:['Honestly,','Wow, okay,','I mean, obviously,'],post:[]},
    sweet:{pre:['Honestly,','Aw,','I mean,'],post:[]},
    anxious:{pre:['I mean,','Okay, so,','Ugh,'],post:[' I\'m freaking out a little.']},
    chill:{pre:['Honestly,','I mean,','Eh,'],post:[]},
    strategic:{pre:['Look,','Realistically,','Here\'s the thing,'],post:[]},
    blunt:{pre:['Honestly?','Real talk,','Look,'],post:[]},
    flirty:{pre:['Not gonna lie,','Honestly,','I mean,'],post:[]},
    goofy:{pre:['Dude,','I mean,','Okay,'],post:[]}
  };
  function flavor(s,p,text,idx){
    const v=VOICE[personaFor(s,p).voice];if(!v||text.length<18||text.length>140)return text;
    if(/^(Yeah|No|Okay|Ok|Wait|Honestly|Look|Dude|Bro|Oh|Aw|Real talk|Think|Listen|Hold on|Ugh|Right|Sure|Ha|Hey|Thanks|Thank|I mean|Eh)\b/i.test(text))return text;
    if(idx===0)return text;
    if(chance(.17))return `${pick(v.pre)} ${lowerFirst(text)}`;
    if(v.post.length&&chance(.07)&&/\.$/.test(text)&&text.length<90)return text+pick(v.post);
    return text;
  }

  /* ---------- week timeline: what has happened, and when the house learns it ---------- */
  function firstOf(evs,type,pred){return evs.find(e=>e.type===type&&(!pred||pred(e)))||null;}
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
  const MOMENT={tempCompDone:['Friday',T(11,45)],nomsDone:['Friday',T(14,10)],selfEvict:['Friday',T(16,40)],replDone:['Friday',T(17,40)],povDraw:['Friday',T(18,5)],povDone:['Saturday',T(17,50)],vetoDone:['Monday',T(13,5)]};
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
    c.hohNoms=(W.noms?.hohNomineeIds||[]).map(hgById).filter(Boolean);
    c.alliances=(s.alliances||[]).filter(a=>a.active!==false).map(a=>({a,members:(a.memberIds||[]).filter(id=>activeIds.includes(id)).map(hgById).filter(Boolean)})).filter(x=>x.members.length>=2);
    return c;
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
  S('card-game','fun','group',['Living Room','Backyard — Patio'],{when:c=>c.minute>=T(14)&&c.count>=4},[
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
  S('pool-group','social','group',['Backyard — Pool'],{when:c=>c.minute>=T(11)&&c.minute<T(19)&&c.count>=4},[
    ['A','Okay, everybody in. Nobody\'s allowed to sit on the edge. // Who\'s getting in? Don\'t be boring.'],
    ['B','The water\'s freezing! You said it was warm! // Hold on, I\'m getting in slow. Don\'t splash me.'],
    ['C','Cannonball! Watch out! // Somebody push him in already.'],
    ['A','You have no mercy! I\'m going to get you back! // My hair! I just did my hair!'],
    ['B','Ha, that\'s exactly what you get. // Don\'t cry about it, it\'s water.'],
    ['C','Okay, new rule: nobody talks about the game for one hour. Pool rules. // Seriously though, can we agree on no game talk out here?'],
    ['A','I\'m okay with that. My brain needs a break. // Fine, but if somebody starts whispering, we\'re all going to know.'],
    ['B','Pinky promise. First one to talk game gets thrown in.']
  ]);
  S('group-dinner','social','group',['Kitchen','Backyard — Patio'],{when:c=>c.minute>=T(17,30)&&c.minute<T(21)&&c.count>=4},[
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
  S('getting-to-know','social','neutral',['Backyard — Patio','Living Room','Kitchen'],{when:c=>c.week<=5||c.count>=10},[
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
  S('getting-ready','social','close',['Bathroom','Bedroom'],{when:c=>c.minute<T(13)||c.minute>=T(17)},[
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
  S('dance-party','fun','group',['Living Room','Backyard — Patio'],{when:c=>c.minute>=T(16)&&c.count>=5},[
    ['A','Okay, nobody\'s allowed to sit down. We\'re doing a dance party. // Somebody put on something we can move to. I need to burn off this stress.'],
    ['B','I can\'t dance, you know that. // I\'m in, but I\'m not responsible for what my body does.'],
    ['C','Nobody can dance. That\'s the point! // Turn it up! Turn it up!'],
    ['A','Okay, you two, do the thing from earlier! // Oh my god, why are you like this?'],
    ['B','I\'m dying. This is awful and I love it. // Somebody is going to fall and it\'s going to be me.'],
    ['C','Best night of the week. // I need water. I need a nap. I need to do this again tomorrow.']
  ]);
  S('storytime','social','close',['Backyard — Hammock','Bedroom','Kitchen'],{when:any},[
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
  S('snoring','drama','tense',['Bedroom','Kitchen'],{when:c=>c.minute<T(13)},[
    ['A','I need you to know I didn\'t sleep at all last night. // Okay, I have to bring something up and I need you not to get defensive.'],
    ['B','What did I do? I was asleep! // Defensive about what?'],
    ['A','That\'s the thing. You were asleep and I wasn\'t, because of the noise. // The snoring. It\'s unreal. It\'s like a chainsaw.'],
    ['B','I don\'t snore. That\'s a lie. // You\'re exaggerating. Nobody\'s ever said that.'],
    ['A','Everybody says it. Ask anyone. // I\'m not exaggerating. I recorded it in my head.'],
    ['B','Wow. Okay. Maybe the bed placement is the issue. // Fine. I\'ll sleep on the couch. Happy?'],
    ['A','I\'m not trying to start a fight. I\'m just tired. // I don\'t want the couch, I want earplugs.']
  ]);
  S('would-you-rather','fun','group',['Living Room','Backyard — Patio','Backyard — Pool'],{when:c=>c.count>=4&&c.minute>=T(13)},[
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
  S('house-meeting-food','drama','group',['Kitchen','Living Room'],{when:c=>c.count>=5&&c.minute>=T(10),groupTense:true},[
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
  S('flirt-pool','flirt','flirt',['Backyard — Pool','Backyard — Hot Tub','Backyard — Hammock'],{when:any},[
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
  S('flirt-kitchen','flirt','flirt',['Kitchen','Living Room','Bedroom'],{when:c=>c.minute>=T(10)},[
    ['A','Can I borrow your shirt? Mine\'s dirty. // Come sit with me, I\'m bored.'],
    ['B','You can borrow my shirt, but I want it back. And a thank you. // Bored with me or just bored?'],
    ['A','Just you. Obviously. // Definitely with you. You\'re the only fun person in this house.'],
    ['B','Wow, high praise. In a house full of idiots. // Stop, I\'m going to blush.'],
    ['A','What? It\'s true. // I\'m serious! You make this place livable.'],
    ['B','You\'re making it hard to not like you. // That\'s dangerous. Careful.'],
    ['A','Who says I\'m trying not to? // Good. Don\'t stop.']
  ]);
  S('crush-secret','flirt','flirt',['Bathroom','Bedroom','Storage Room'],{when:late},[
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
  S('petty-argument','drama','tense',['Kitchen','Living Room','Backyard — Patio'],{when:c=>c.minute>=T(10)},[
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
  S('confront-trust','drama','tense',['Living Room','Backyard — Patio','Kitchen'],{when:c=>c.week>=2},[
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
  S('big-blowup','drama','group',['Living Room','Kitchen'],{when:c=>c.count>=5,groupTense:true},[
    ['A','Everybody in this house is whispering and I\'m sick of it! // Can somebody tell me why every conversation stops when I walk in?'],
    ['B','Nobody\'s whispering about you. You\'re being dramatic. // Calm down, no one\'s doing anything.'],
    ['C','I don\'t know why we\'re doing this right now. // You can\'t just yell at everybody.'],
    ['A','I\'m not yelling! I\'m asking a simple question! // Then why does everybody look guilty?'],
    ['B','Because you\'re yelling! // Maybe if you weren\'t so intense, people would talk to you.'],
    ['C','Okay, okay. Both of you stop. // This is exactly what production wants. Let\'s all breathe.'],
    ['A','Fine. I\'m done. // I\'m just tired of being left out.'],
    ['B','Nobody\'s leaving you out. Come sit down. // We\'ll talk later, when everybody\'s calmer.']
  ]);
  S('apology','emotional','frenemy',['Backyard — Patio','Bedroom','Kitchen'],{when:any},[
    ['A','Do you have a second? I owe you an apology. // I\'ve been feeling bad about yesterday.'],
    ['B','You don\'t have to. // Okay. I\'m listening.'],
    ['A','I do. I was out of line and I took everything out on you. // I snapped and it wasn\'t fair. This place is getting to me.'],
    ['B','Thank you. I was kind of hurt, honestly. // I appreciate that. I wasn\'t exactly perfect either.'],
    ['A','I know. I\'m sorry. I like having you in my corner. // I never want to be the person who makes this place worse.'],
    ['B','You\'re not. We\'re good. Come here. // We\'re good. Let\'s just let it go.']
  ]);
  S('jealous','drama','frenemy',['Bedroom','Living Room','Kitchen'],{x:'liked',when:any},[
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
  S('nominee-blowup','drama','hohnom',['HOH Room','Living Room','Backyard — Patio'],{when:c=>c.hasNoms&&c.hoh&&!c.vetoDone,needTense:true},[
    ['A','You and I need to talk. Now. // Got a minute? Because I have a lot to say.'],
    ['B','I\'m listening, but I\'m not going to be yelled at. // I figured you\'d come find me.'],
    ['A','You put me on the block after everything I\'ve done for you in this game! // I\'m not going to pretend I\'m okay with this.'],
    ['B','It\'s the game. It\'s not something I did to hurt you. // I made a choice. I\'d do it again.'],
    ['A','That\'s a cop out. // Then say it to my face. I\'m not a pawn, I\'m a person.'],
    ['B','Fine. You\'re a threat. I don\'t trust where your head is at. // You\'ve been playing both sides. Everybody sees it.'],
    ['A','That\'s a lie and you know it. // Wow. So that\'s what you really think.'],
    ['B','I\'m done with this conversation. // We can talk when you\'ve calmed down.']
  ]);
  S('noms-speculate','strategy','any',['Living Room','Bedroom','Kitchen','Bathroom'],{when:c=>!c.hasNoms&&c.day==='Friday'&&c.minute>=T(8,30)&&c.minute<T(13),hohNotInScene:true},[
    ['A','The ceremony is today. I feel like I\'m going to be sick. // Ceremony day. I didn\'t sleep at all.'],
    ['B','Same. Everyone keeps saying they\'re safe and I don\'t believe it. // Let\'s not talk about it. I\'ll just freak out.'],
    ['A','Who do you think {hoh} puts up? // I\'ve got three guesses. And I don\'t like any of them.'],
    ['B','I honestly don\'t know. {hoh} has been so quiet. // Could be a few people. I just hope it\'s not me.'],
    ['A','If it\'s me, I\'m going to cry. If it\'s you, I\'m going to cry for you. // I\'m going to go shower. Maybe it\'ll calm me down.'],
    ['B','Good luck. Whatever happens, we\'re good, okay? // Let\'s meet up right after.']
  ]);
  S('noms-speculate-b','strategy','any',['Kitchen','Bedroom','Backyard — Patio'],{when:c=>!c.hasNoms&&c.day==='Friday'&&c.minute>=T(8,30)&&c.minute<T(13),hohNotInScene:true},[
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
  S('veto-day-morning','social','group',['Kitchen','Living Room'],{when:c=>c.day==='Saturday'&&c.minute<T(14)&&c.count>=4},[
    ['A','Is it today? Is the veto today? My stomach hurts. // Did anybody sleep? I\'m wrecked.'],
    ['B','Pretty sure it\'s today. They always do it when you least expect. // I barely slept. I kept running through every possible comp.'],
    ['C','Just don\'t think about it. Eat something. // Whoever\'s playing, please eat. You can\'t compete on a coffee and a granola bar.'],
    ['A','I\'m going to throw up. // I\'m fine. I\'m so fine. I\'m totally fine.'],
    ['B','You\'re not fine. It\'s okay. // We\'re all freaking out. It\'s a thing.'],
    ['C','Good luck to everybody. Seriously. May the best person win. // And may it not be anybody who\'s going to ruin my week.']
  ]);
  S('veto-day-morning-b','social','group',['Kitchen','Backyard — Patio'],{when:c=>c.day==='Saturday'&&c.minute<T(14)&&c.count>=4},[
    ['A','Does anybody know what time it is? Today feels like it\'s going to be a big one. // I woke up feeling like something\'s about to happen.'],
    ['B','It\'s veto day. Everything feels like that on veto day. // That\'s just nerves. It\'s always like that.'],
    ['C','I\'m just going to eat as much as I can. You can\'t play a comp on an empty stomach. // I don\'t care about anything until I\'ve had a coffee.'],
    ['A','Do you think they\'ll make us do something gross? // Please let it be a puzzle. I\'m good at puzzles.'],
    ['B','It\'s going to be something slippery. It\'s always something slippery. // Last time I got a face full of slime. Never again.'],
    ['C','Good luck to everyone playing. Don\'t forget the rest of us who just want to watch from the couch. // Somebody grab the popcorn.']
  ]);
  S('veto-day-ready','fun','group',['Living Room','Bedroom'],{when:c=>c.day==='Saturday'&&c.minute>=T(12,30)&&c.minute<T(14,15)&&c.povPlayersKnown,pp:true},[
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
  S('post-ceremony','strategy','any',['Bedroom','Backyard — Patio','Living Room'],{when:c=>c.vetoDone&&c.day==='Monday',povNotInScene:true},(c)=>[
    ['A',c.vetoUsed?'I did not see that coming. {pov} actually used it. // So {pov} used the veto. I need a second to process.':'And {pov} didn\'t use it. So nothing changes. // Wow. {pov} just kept it. I thought something would happen.'],
    ['B',c.vetoUsed?'I know. The whole room went silent. // It\'s going to change everything for the vote.':'Honestly, I was ready for a shakeup. // I guess it\'s still the same two sitting there.'],
    ['A',c.repl?'And now {repl} is on the block. That\'s going to be a mess. // So {repl} goes up. How does that change the numbers?':'So now we count votes. // Now it\'s about votes.'],
    ['B','I think we have a few days of chaos before Thursday. // We need to know where everybody stands.'],
    ['A','Let\'s not freak out. We\'ll talk to people one at a time. // Okay. We\'ll split up and see who\'s who.'],
    ['B','Sounds good. Keep it quiet.']
  ]);
  S('post-ceremony-b','strategy','any',['Bedroom','Backyard — Patio','Kitchen'],{when:c=>c.vetoDone&&c.day==='Monday',povNotInScene:true},(c)=>[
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
  S('alliance-meet','alliance','alliance',['Bedroom','Backyard — Patio','Bathroom','Storage Room'],{when:c=>c.alliances.length>0},(c,P)=>[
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
  S('alliance-hoh','alliance','alliance',['HOH Room'],{when:c=>c.hoh&&!c.hasNoms&&c.hohNoms.length>=2&&c.alliances.some(x=>x.members.some(m=>m.id===c.hoh.id)&&x.members.length>=3),hohAlliance:true},[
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
  S('alliance-hoh-friction','drama','allyhohnom',['HOH Room','Bedroom','Backyard — Patio'],{when:c=>c.hasNoms&&!c.vetoDone,needAllyHohNom:true},[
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
  S('rumor-mill','strategy','group',['Living Room','Kitchen','Backyard — Patio'],{when:c=>c.week>=2&&c.count>=6&&c.hasNoms},[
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
  S('prev-evict-react','react','any',['Living Room','Kitchen','Bedroom','Backyard — Patio'],{when:c=>!!c.prevOut&&c.day==='Thursday'&&c.minute<T(21)},[
    ['A','I still can\'t believe {out} is gone. // That was so weird, watching {out} walk out that door.'],
    ['B','I know. The house already feels different. // It hasn\'t sunk in yet. I keep expecting {out} to walk in.'],
    ['A','Did you see the votes? Some of those surprised me. // I\'m still mad about how some people voted.'],
    ['B','Me too. People are not who they say they are. // That\'s the game. People don\'t say who they\'re voting for until they\'re standing there.'],
    ['A','It\'s going to be a long week. // And now a new HOH. Everybody\'s going to be scrambling.'],
    ['B','Let\'s just keep our heads down tonight. // Come on, let\'s grab food. I can\'t think on an empty stomach.']
  ]);
  S('prev-evict-react-b','react','any',['Living Room','Bedroom','Backyard — Patio'],{when:c=>!!c.prevOut&&c.day==='Thursday'&&c.minute<T(21)},[
    ['A','The room feels so quiet without {out}. // I keep looking over at {out}\'s bed.'],
    ['B','I know. It\'s so strange. One minute they\'re here, the next minute they\'re gone. // Same. It still doesn\'t feel real.'],
    ['A','Did you see the way everyone reacted when the votes came out? // I wasn\'t expecting some of those votes.'],
    ['B','It was like a movie. Half the house looked guilty. // Honestly, that\'s going to be a topic for the next three days.'],
    ['A','Do you think {out} knew? // I hope {out} isn\'t too mad at me.'],
    ['B','I think {out} knew the whole time. It\'s the game. // We\'ll all find out how we feel in a few weeks.']
  ]);
  S('prev-evict-react-c','react','any',['Kitchen','Living Room','Backyard — Patio'],{when:c=>!!c.prevOut&&c.day==='Thursday'&&c.minute<T(21)},[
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
  S('hoh-celebrates','social','hoh',['HOH Room'],{when:c=>c.hoh&&c.day==='Thursday'&&c.minute<T(22)},[
    ['A','Come see the room! Look at this! There\'s a whole wall of photos! // Okay, I\'m obsessed with this room already.'],
    ['B','I love this. You totally earned it. // It\'s huge. Ugh, I\'m jealous. I\'ll sleep on the floor if you let me.'],
    ['A','I need a minute to think before I decide anything. For now, I just want to enjoy it. // Everyone\'s going to be so nice to me this week. I know it. It\'s still fun.'],
    ['B','Enjoy it. You deserve it. // Take a picture of it. For when we\'re out.'],
    ['A','I wish I could have shown my family. // This is the coolest thing that\'s ever happened to me.']
  ]);
  S('hoh-celebrates-b','social','hoh',['HOH Room'],{when:c=>c.hoh&&c.day==='Thursday'&&c.minute<T(22)},[
    ['A','Okay, tour time. Look at the bed. LOOK at it. // Do you want to see the best part? The little basket of treats.'],
    ['B','I\'m jealous and also proud. // This is not fair. I want to live here.'],
    ['A','I almost fell off the stairs. Twice. // I was shaking so much when I won I almost couldn\'t read the letter.'],
    ['B','That\'s the best. We\'ll remember that. // I\'m really happy for you. It was a great comp.'],
    ['A','Okay, but I need to think about the week. It\'s a lot. // I know I should be thinking, but I just want to sit on this bed.'],
    ['B','Sit. Enjoy it. Tomorrow\'s a new day. // You\'ve earned five minutes of just being happy.']
  ]);
  S('vote-confront','drama','prevvote',['Kitchen','Backyard — Patio','Bedroom','Living Room'],{when:c=>!!c.prevOut&&c.prevVotes.length>0&&(c.day==='Thursday'&&c.minute>=T(18)||c.day==='Friday'&&c.minute<T(12)),needPrevVote:true},[
    ['A','Can I ask you something and you tell me the truth? Did you vote to send {out} home? // I want to talk about last night\'s vote.'],
    ['B','Yeah. I did. I\'m not going to lie. // Why, what did you hear?'],
    ['A','I just thought you were closer to {out} than that. // I thought we were on the same page.'],
    ['B','It wasn\'t personal. It was what was best for my game. // I made the call that made the most sense for me.'],
    ['A','I understand that. I\'m just trying to figure out where I stand with you. // Fine, but I\'m not going to pretend it doesn\'t sting.'],
    ['B','You stand fine with me. That\'s a separate thing. // I get it. If it helps, I wasn\'t looking forward to it.'],
    ['A','Okay. Let\'s keep it honest from here. // We\'ll see. Actions from now on.']
  ]);
  S('vote-thanks','strategy','prevvote',['Kitchen','Backyard — Patio','Bedroom'],{when:c=>!!c.prevOut&&c.prevVotes.length>0&&c.day==='Thursday'&&c.minute>=T(18),needPrevVote:true,sameVote:true},[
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
  S('returnee-cam','cam','solo',['Bedroom','Backyard — Lounge chairs'],{when:c=>!!c.returnee&&c.day==='Thursday'&&c.minute<T(23,30),isReturnee:true},[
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
  S('self-evict-react','react','any',['Living Room','Bedroom','Kitchen'],{when:c=>!!c.selfEvicted&&c.day==='Friday',needSelf:true},[
    ['A','I can\'t believe {selfev} just walked out. Like, left. // So {selfev} is gone? Just like that?'],
    ['B','I know. I didn\'t see it coming at all. // I\'m in shock. Nobody even said goodbye.'],
    ['A','What does that mean for the nominations? // Was it because of the nominations? I feel awful.'],
    ['B','It means {hoh} has to name a replacement now. // I think {selfev} just couldn\'t take it anymore.'],
    ['A','This game is crazy. // Poor {selfev}. I hope everything\'s okay.'],
    ['B','Me too. Let\'s just make sure we\'re safe. // We should talk to {hoh} before the replacement.']
  ]);
  S('entry-newbie','react','any',['Living Room','Kitchen','Backyard — Patio'],{when:c=>!!c.W.entry&&c.day==='Thursday'&&c.minute<T(23),needEntry:true},[
    ['A','So, {entrant}. You walk in last and now you\'re deciding who\'s safe. // I\'m kind of obsessed that {entrant} just walked in and everything changed.'],
    ['B','Honestly, I\'m so confused. How does that even work? // I can\'t decide if it\'s great or terrible.'],
    ['A','I like {entrant}. But I don\'t know what to make of that. // I don\'t trust anyone who has that much power.'],
    ['B','Me neither. Let\'s see where it goes. // Let\'s be nice to {entrant}. For now.']
  ]);
  S('bracelet-chat','react','any',['Bedroom','Backyard — Patio','Living Room'],{when:c=>!!c.W.bracelets&&c.week===1&&c.day==='Thursday'&&c.minute<T(23),needBracelets:true},[
    ['A','So some people got bracelets and some people didn\'t. That\'s going to leave a mark. // That whole bracelet thing was brutal.'],
    ['B','I know. It basically split the house in half. // I can\'t stop thinking about who got one and who didn\'t.'],
    ['A','I\'m not mad. But I\'m going to remember. // Do you think it\'s because of first impressions?'],
    ['B','Probably. First impressions are everything. // I don\'t know. I just hope it doesn\'t come back on us.']
  ]);
  S('temp-react','react','any',['Living Room','Kitchen','Backyard — Patio'],{when:c=>c.tempCompDone&&c.tempWinner&&c.tempLoser&&c.day==='Friday'&&c.minute<T(14),needTemp:true},[
    ['A','So {tempwin} won the competition and is safe. And {temploser} is going up. // That competition was brutal. {tempwin} is immune and {temploser} is a nominee.'],
    ['B','I feel terrible for {temploser}. That\'s a nightmare. // {tempwin} looked so calm. I\'m jealous.'],
    ['A','Do you think {hoh} will go after {temploser} too? // This changes everything about the nominations.'],
    ['B','It definitely changes the math. We\'ll see. // At least {hoh} only has to put up two others.'],
    ['A','I\'m just glad it wasn\'t me. // I\'m too nervous to even think about it.']
  ]);

  /* ===== cam talks: a houseguest alone with the camera ===== */
  S('firstpress-cam','cam','solo',['Bedroom','Bathroom'],{when:c=>c.week===1&&c.day==='Thursday'&&c.minute>=T(18)&&!!c.W.firstPress,isFirstPress:true},[
    ['A','I took the money. I\'m not going to lie, it feels good and terrible at the same time. // I\'ve got $25,000 in my back pocket and I can\'t tell anybody.'],
    ['A','I had to sit out the first HOH. I tried to act like it was my choice. I\'m not sure anyone bought it. // The second I walked in here, I became a target. That\'s just how it is.'],
    ['A','I\'m playing smart. I\'m going to stay friendly and not give anyone a reason to look at me. // The money doesn\'t mean anything if I\'m the first one out the door.']
  ]);
  S('den-cam','cam','solo',['Bedroom','Bathroom','Storage Room'],{when:c=>!!c.W.den&&c.day==='Friday'&&c.minute>=T(8)&&c.minute<T(14),isDenHolder:true},(c)=>{
    const p=c.W.den.powerId;
    return [
      ['A',p==='pendant'?'I took the Pendant of Protection. I\'m safe for the next three evictions, but somebody else is cursed because of me. // The Pendant is mine. Nobody can know. If they find out, I\'m done.':p==='ring'?'I took the Ring of Replacement. And three people had to put on toad costumes because of me. That\'s a lot of guilt. // I\'ve got the ring. I can swap myself into the veto. And three people are wearing toad costumes because of me.':'I have the Halting Hex. I can stop an eviction. Do you know how much power that is? // I took the Halting Hex. I can stop an eviction. And that\'s all I\'m going to say.'],
      ['A','The hard part is acting normal. Everyone\'s going to ask me questions. // I just have to stay calm and keep it quiet.'],
      ['A','I\'m telling nobody. Not even the people I trust. // This is the biggest secret I\'ve ever kept.']
    ];
  });
  S('curse-cam','cam','solo',['Bedroom','Bathroom'],{when:c=>!!c.W.den&&c.W.den.powerId==='pendant'&&c.day==='Friday'&&c.minute>=T(8)&&c.minute<T(14),isCursed:true},[
    ['A','I\'ve been cursed. At some point in the next three weeks, I have to put myself up as a third nominee. // Big Brother told me I have to volunteer as a third nominee in one of the next three weeks.'],
    ['A','I can\'t say anything. If I do, they\'ll know there\'s a Den and that somebody took something. // I don\'t even know who did this to me. That\'s the worst part.'],
    ['A','I\'ll just keep making friends and hope the nominations don\'t line up wrong. // The only thing I can do is win HOH and hope.']
  ]);
  S('tree-cam','cam','solo',['Bedroom','Bathroom','Storage Room'],{when:c=>!!c.W.tree&&c.day==='Friday'&&c.minute>=T(8)&&c.minute<T(14),isTreeHolder:true},(c)=>{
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

  /* ---------- filling a scene with real people ---------- */
  function sceneTokens(c,P){
    const t={};
    ['A','B','C','D'].forEach(r=>{if(P[r])t[r]=nick(P[r]);});
    if(P.X)t.X=nick(P.X);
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
    return t;
  }
  function fill(str,tok){let bad=false;const out=str.replace(/\{(\w+)\}/g,(m,k)=>{if(tok[k]==null){bad=true;return m;}return tok[k];});return bad?null:out;}

  /* ---------- choosing who is in a scene ---------- */
  function weightOf(p,U){return 1/(1+1.5*(U.app[p.id]||0)+.15*(U.total[p.id]||0));}
  function wpick(list,wf){
    if(!list.length)return null;
    const ws=list.map(wf),sum=ws.reduce((a,b)=>a+b,0);if(!(sum>0))return pick(list);
    let r=Math.random()*sum;for(let i=0;i<list.length;i++){r-=ws[i];if(r<=0)return list[i];}return list[list.length-1];
  }
  const pairKey=(a,b)=>[a.id,b.id].sort().join('|');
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
    return true;
  }
  function choose(c,sc,U){
    const ex=excludedIds(c,sc);
    const people=c.active.filter(p=>!ex.has(p.id));
    const s=c.s,P={};
    const W2=p=>weightOf(p,U);
    const inPeople=h=>people.some(p=>p.id===h.id);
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
      P.A=c.hoh;P.B=wpick(pool,W2);const t=tone(s,P.A,P.B);if(sc.needTense&&!(t==='tense'||t==='frenemy'))return null;
    }
    else if(pm==='nomfriend'){
      const pool=sc.replIsA?(c.repl?[c.repl]:[]):c.noms;P.A=wpick(pool.filter(inPeople),W2);if(!P.A)return null;
      const cand=people.filter(p=>p.id!==P.A.id&&!c.noms.some(n=>n.id===p.id));
      P.B=wpick(cand,p=>W2(p)*(1+Math.max(0,socialScore(s,P.A,p))/25)**2*(tone(s,P.A,p)==='close'?3:1));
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
      const cand=people.filter(p=>p.id!==c.hoh.id&&!bad.has(p.id)&&tone(s,c.hoh,p)==='close');if(!cand.length)return null;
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
      let pool=c.alliances.filter(x=>x.members.filter(inPeople).length>=3);
      if(sc.hohAlliance)pool=pool.filter(x=>x.members.some(m=>m.id===c.hoh?.id));
      const al=pool.length?wpick(pool,x=>(1+x.members.length)/(1+(U.alliance[x.a.id]||0))):null;if(!al)return null;
      let mem=al.members.filter(inPeople);
      const take=Math.min(mem.length,chance(.5)?3:4);
      if(sc.hohAlliance){const rest=shuffle(mem.filter(m=>m.id!==c.hoh.id)).slice(0,take-1);mem=[c.hoh,...rest];}
      else mem=shuffle(mem).sort((a,b)=>W2(b)-W2(a)).slice(0,take);
      P.A=mem[0];P.B=mem[1];P.C=mem[2];P.D=mem[3];P.alliance=al.a;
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
          grp.push(wpick(rest,p=>W2(p)*(sc.groupTense?(grp.some(g=>tone(s,g,p)==='tense')?4:.7):(grp.every(g=>tone(s,g,p)!=='tense')?2:.3))));
        }
        if(sc.groupTense&&!grp.some((a,i)=>grp.some((b,j)=>j>i&&tone(s,a,b)==='tense')))return null;
        [P.A,P.B,P.C,P.D]=grp;
      }
    }
    else if(pm==='flirt'){
      const pairs=[];people.forEach((a,i)=>people.forEach((b,j)=>{if(j>i){const f=Math.max(flirtScore(s,a,b),romanceBoost(s,a,b)?75:0);if(f>=55)pairs.push([a,b,f]);}}));
      if(!pairs.length)return null;
      const pr=wpick(pairs,x=>(W2(x[0])+W2(x[1]))*(x[2]/50)/(1+(U.pairs[pairKey(x[0],x[1])]||0)));
      [P.A,P.B]=chance(.5)?[pr[0],pr[1]]:[pr[1],pr[0]];
    }
    else{
      const tones=modeTone(pm);const pairs=[];
      people.forEach(a=>people.forEach(b=>{if(a.id!==b.id){if(sc.pairInterest&&!personaFor(s,a).interests.length)return;if(!tones||tones.includes(tone(s,a,b)))pairs.push([a,b]);}}));
      if(!pairs.length)return null;
      const pr=wpick(pairs,x=>W2(x[0])*W2(x[1])/(1+1.2*(U.pairs[pairKey(x[0],x[1])]||0))*(pm==='close'?1+Math.max(0,socialScore(s,x[0],x[1]))/40:1));
      P.A=pr[0];P.B=pr[1];
    }
    if(!P.A)return null;
    if(pm!=='solo'&&pm!=='group'&&pm!=='alliance'&&!P.B)return null;
    if(sc.x){
      const rest=people.filter(p=>![P.A,P.B,P.C,P.D].filter(Boolean).some(q=>q.id===p.id));
      if(!rest.length)return null;
      const sorted=rest.slice().sort((a,b)=>socialScore(s,P.A,a)-socialScore(s,P.A,b));
      P.X=sc.x==='liked'?pick(sorted.slice(-3)):pick(sorted.slice(0,3));
    }
    return P;
  }
  function extraTokens(c,sc,P){
    // Guard rails: never let a scene contradict who is actually in it.
    if(sc.id.indexOf('vote-intent')===0){const v=c.voteOf(P.A.id);if(!v||v.id===P.B.id||c.hoh?.id===P.A.id||c.noms.some(n=>n.id===P.A.id))return null;return {vt:nick(v)};}
    if(sc.id.indexOf('campaign-vote')===0&&c.hoh&&P.B.id===c.hoh.id)return null;
    return {};
  }
  function runScene(c,sc,P,extra){
    const tok=Object.assign(sceneTokens(c,P),extra||{});
    if(sc.pairInterest){tok.interest=pick(personaFor(c.s,P.A).interests);}
    const tp=topicsFrom(c.s);if(tp.length)tok.topic=pick(tp);
    const tn=P.B?tone(c.s,P.A,P.B):'neutral';
    const raw=typeof sc.lines==='function'?sc.lines(c,P,tn):sc.lines;
    const out=[];let idx=0;
    const used=c._U?c._U.alt:{};
    // Variants are written as matching sets, so one variant number is used for the whole scene
    // (this keeps every reply answering the line before it). The least-used set is preferred.
    const built=raw.map(([role,str])=>({role,alts:str.split(' // ').map(a=>fill(a,tok))}));
    const maxV=Math.max(1,...built.map(b=>b.alts.length));
    let vi=0,bestScore=Infinity;
    for(const v of shuffle([...Array(maxV).keys()])){
      const sc2=built.reduce((n,b)=>n+(used[b.alts[v]||b.alts[0]]||0),0);
      if(sc2<bestScore){bestScore=sc2;vi=v;}
    }
    built.forEach(b=>{
      const who=P[b.role];if(!who)return;
      let text=b.alts[vi]!=null?b.alts[vi]:b.alts[0];
      if(text==null)text=b.alts.find(a=>a!=null);
      if(text==null)return;
      used[text]=(used[text]||0)+1;
      out.push({speaker:nick(who),speakerId:who.id,text:flavor(c.s,who,text,idx)});idx++;
    });
    if(P.B&&!P.C&&OPEN_OK.has(sc.kind)&&sc.pair!=='solo'){
      const rot=bank=>{const b=bank.slice().sort((x,y)=>((used[x[0][1]]||0)-(used[y[0][1]]||0))||(Math.random()-.5))[0];used[b[0][1]]=(used[b[0][1]]||0)+1;return b;};
      const pre=chance(.22)?rot(OPENERS):null,post=chance(.18)?rot(CLOSERS):null;
      if(pre&&!/^Hey[,.]/.test(out[0]?.text||''))out.unshift(...pre.map(([r,t])=>({speaker:nick(P[r]),speakerId:P[r].id,text:t})));
      if(post)out.push(...post.map(([r,t])=>({speaker:nick(P[r]),speakerId:P[r].id,text:t})));
    }
    const minLines=sc.pair==='solo'?2:5;
    if(out.length<minLines)return null;
    return {lines:out,loc:pick(sc.loc)};
  }
  function trimRepeats(lines){
    const seen=new Set();return lines.filter(l=>{const k=l.speakerId+'|'+l.text;if(seen.has(k))return false;seen.add(k);return true;});
  }

  /* ---------- the daily schedule (BBT) ---------- */
  const W0={social:3,fun:2,gossip:2,strategy:2,emotional:1.2,alliance:1,flirt:1,cam:1.5,drama:1,react:0};
  const DAYCFG={
    'Thursday':{start:T(17,10),end:T(23,55),n:[10,13],w:{social:3,fun:2,gossip:2,strategy:1.5,emotional:1.2,alliance:1.2,flirt:1,cam:1.5,drama:.7},
      fixed:[[T(17,12),['hoh-celebrates']],[T(17,48),['prev-evict-react']],[T(18,25),['new-hoh-reaction']],[T(19,5),['entry-newbie','returnee-back']],[T(19,50),['bracelet-chat','hex-aftermath']],[T(20,10),['vote-confront','vote-thanks']],[T(20,40),['returnee-cam','firstpress-cam']],[T(21,40),['hoh-safe-friend']],[T(22,30),['alliance-hoh']],[T(23,25),['hoh-cam-pre']]]},
    'Friday':{start:T(8,30),end:T(23,50),n:[12,15],w:{strategy:3,social:2,gossip:2,drama:2,emotional:2,cam:2,alliance:1.2,fun:1,flirt:1},
      fixed:[[T(9,0),['hoh-room-plan']],[T(9,12),['den-cam']],[T(9,30),['curse-cam']],[T(9,42),['tree-cam']],[T(9,55),['pre-noms-worry']],[T(11,55),['temp-react']],[T(12,0),['cam-temp']],[T(12,15),['noms-speculate']],[T(14,25),['hoh-explains','nominee-blowup']],[T(14,55),['nominee-reacts']],[T(15,30),['cam-hoh-post']],[T(16,0),['cam-nominee']],[T(16,55),['self-evict-react']],[T(17,50),['repl-reacts']],[T(18,25),['veto-pre']],[T(19,10),['nominees-together']],[T(20,0),['alliance-protect']],[T(20,45),['alliance-hoh-friction']]],
      downs:[[T(9,50),T(11,45),'Temptation Competition','tempcomp'],[T(12,50),T(14,10),'Nomination Ceremony']]},
    'Saturday':{start:T(8,40),end:T(23,45),n:[11,14],w:{social:3,strategy:2.5,fun:2,gossip:2,emotional:1.5,cam:1.5,alliance:1,flirt:1,drama:1},
      fixed:[[T(9,0),['veto-day-morning']],[T(10,30),['veto-pre']],[T(13,30),['veto-day-ready']],[T(18,20),['pov-cam']],[T(18,55),['nominee-asks-pov']],[T(20,10),['pov-hoh-negotiate']]],
      downs:[[T(14,15),T(17,40),'Power of Veto Competition','pov']]},
    'Sunday':{start:T(9,0),end:T(23,45),n:[11,14],w:{strategy:2.5,social:2.5,gossip:2,emotional:1.5,drama:1.5,alliance:1.5,cam:1.5,flirt:1,fun:1.5},
      fixed:[[T(10,0),['nominee-asks-pov']],[T(12,30),['pov-hoh-negotiate']],[T(15,0),['pov-cam']],[T(17,45),['campaign-early']],[T(19,30),['alliance-meet']],[T(21,0),['nominees-together']]]},
    'Monday':{start:T(8,45),end:T(23,40),n:[12,15],w:{strategy:3,social:2,gossip:2,drama:1.5,emotional:1.5,alliance:1.5,cam:1.5,flirt:1,fun:1},
      fixed:[[T(9,10),['nominee-asks-pov']],[T(10,45),['pov-cam']],[T(13,35),['post-ceremony']],[T(14,20),['repl-reacts']],[T(16,0),['campaign-early']],[T(19,30),['alliance-meet']]],
      downs:[[T(12,0),T(13,5),'Veto Ceremony']]},
    'Tuesday':{start:T(9,0),end:T(23,30),n:[11,14],w:{strategy:3,social:2,gossip:2,drama:1.5,emotional:1.5,alliance:1.5,cam:1.5,flirt:1,fun:1},
      fixed:[[T(10,30),['campaign-vote']],[T(14,0),['vote-count']],[T(17,30),['campaign-vote']],[T(20,0),['alliance-meet']]]},
    'Wednesday':{start:T(8,55),end:T(23,35),n:[11,14],w:{strategy:3,social:2,gossip:2,drama:1.5,emotional:2,alliance:1.5,cam:1.5,flirt:1,fun:1},
      fixed:[[T(10,0),['campaign-vote']],[T(13,30),['vote-count']],[T(16,0),['vote-intent']],[T(19,0),['campaign-vote']]]},
    'Thursday-pre-eviction':{start:T(8,30),end:T(14,40),n:[7,9],w:{strategy:3,social:2,emotional:2,gossip:1.5,cam:2,alliance:1.5,drama:1,flirt:.6,fun:1},
      fixed:[[T(9,10),['campaign-vote']],[T(10,30),['vote-intent']],[T(11,0),['cam-eviction-nerves']],[T(11,40),['hex-cam']],[T(12,20),['vote-count']]],
      downs:[[T(14,50),T(15,40),'Live Eviction']]}
  };
  function inDown(cfg,m){return (cfg.downs||[]).some(d=>m>=d[0]-4&&m<=d[1]+2);}
  const kindOut=sc=>sc.kind==='cam'?'cam-talk':sc.kind;
  const CAP3=['campaign-vote','nominee-asks-pov','pov-cam','vote-count','vote-intent','campaign-early','alliance-meet','nominee-reacts','hoh-explains'];

  function placeScene(c,candidates,U,W){
    const pool=candidates.filter(sc=>ready(c,sc)&&!(W.dayUsed&&W.dayUsed[sc.id])&&(W.used[sc.id]||0)<(CAP3.includes(sc.family)?3:2));
    const order=[];let rest=pool.slice();
    while(rest.length){const sc=wpick(rest,x=>1/(1+(U.scene[x.id]||0)*.6+(W.used[x.id]||0)*3));order.push(sc);rest=rest.filter(x=>x!==sc);}
    for(const sc of order){
      for(let k=0;k<5;k++){
        const P=choose(c,sc,U);if(!P)continue;
        const extra=extraTokens(c,sc,P);if(!extra)continue;
        const r=runScene(c,sc,P,extra);if(!r)continue;
        return {sc,P,r};
      }
    }
    return null;
  }
  function recordUse(U,W,hit){
    const {sc,P}=hit;U.scene[sc.id]=(U.scene[sc.id]||0)+1;W.used[sc.id]=(W.used[sc.id]||0)+1;W.dayUsed[sc.id]=1;
    const ppl=[P.A,P.B,P.C,P.D].filter(Boolean);
    ppl.forEach(p=>{U.app[p.id]=(U.app[p.id]||0)+1;U.total[p.id]=(U.total[p.id]||0)+1;});
    if(P.A&&P.B)U.pairs[pairKey(P.A,P.B)]=(U.pairs[pairKey(P.A,P.B)]||0)+1;
    if(P.alliance)U.alliance[P.alliance.id]=(U.alliance[P.alliance.id]||0)+1;
  }
  function itemFrom(minute,hit){
    const ppl=[hit.P.A,hit.P.B,hit.P.C,hit.P.D].filter(Boolean);
    const lines=trimRepeats(hit.r.lines);
    const loc=hit.sc.kind==='cam'?`${hit.r.loc} — Cam talk`:hit.r.loc;
    return {time:timeLabel(minute),minute,text:lines.map(l=>`${l.speaker}: ${l.text}`).join(' '),participants:ppl.map(p=>p.id),kind:kindOut(hit.sc),location:loc,dialogue:lines.map(l=>({speaker:l.speaker,speakerId:l.speakerId,text:l.text}))};
  }
  function marker(minute,text,people){return {time:timeLabel(minute),minute,text,participants:(people||[]).filter(Boolean).map(p=>p.id),kind:'feed-break'};}

  function generateDay(s,W,anchor,day,U,wants){
    const cfg=DAYCFG[day];if(!cfg)return [];
    const items=[],mk=m=>{const c=makeCtx(s,W,anchor,day,m);c._U=U;return c;};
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
    let prevCats=[];
    const put=(minute,hit)=>{items.push(itemFrom(minute,hit));recordUse(U,W,hit);usedMin.add(minute);};
    // Story beats that depend on this week's real events.
    cfg.fixed.forEach(([m,ids])=>{
      if(inDown(cfg,m)||chance(.12))return;
      const c=mk(m);
      for(const id of ids){
        const fam=SCENES.filter(x=>x.family===id);if(!fam.length)continue;
        const hit=placeScene(c,fam,U,W);
        if(hit){put(m+Math.floor(Math.random()*9)-4,hit);break;}
      }
    });
    // Fill the rest of the day with a mix of everyday scenes.
    const target=cfg.n[0]+Math.floor(Math.random()*(cfg.n[1]-cfg.n[0]+1))+(mk(cfg.start).count>=12?1:0);
    const w=Object.assign({},W0,cfg.w);
    if(wants.strategy)w.strategy*=1.6;
    if(wants.casual){w.social*=1.6;w.fun*=1.4;w.emotional*=1.3;}
    if(wants.drama){w.drama*=2;w.gossip*=1.4;}
    if(wants.campaign&&['Sunday','Monday','Tuesday','Wednesday','Thursday-pre-eviction'].includes(day))w.strategy*=1.4;
    let guard=0;
    while(items.filter(i=>i.kind!=='feed-break').length<target&&guard++<120){
      const minute=cfg.start+Math.floor(Math.random()*(cfg.end-cfg.start));
      if(inDown(cfg,minute)||[...usedMin].some(m=>Math.abs(m-minute)<14))continue;
      if(wants.lateNight&&minute<T(22)&&chance(.3))continue;
      const c=mk(minute);
      const cats=Object.keys(w).filter(k=>w[k]>0&&!(prevCats.length>=2&&prevCats[0]===k&&prevCats[1]===k));
      const order=[];let rest=cats.slice();
      while(rest.length){const k=wpick(rest,x=>w[x]*(late(c)&&x==='emotional'?1.6:1));order.push(k);rest=rest.filter(x=>x!==k);}
      let hit=null;
      for(const k of order){hit=placeScene(c,SCENES.filter(x=>x.kind===k),U,W);if(hit)break;}
      if(!hit)continue;
      put(minute,hit);prevCats=[hit.sc.kind,...prevCats].slice(0,2);
    }
    return items.filter(it=>!/[{}]|undefined|\bnull\b/.test(it.text)).sort((a,b)=>a.minute-b.minute);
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
    const U={scene:{},total:{},pairs:{},alliance:{},app:{},alt:{}};
    const wants=feedWants(s);
    const weeks=[...new Set(original.map(e=>e.week).filter(w=>typeof w==='number'&&w>=1))].sort((a,b)=>a-b);
    const opening=original.filter(e=>e.week===0),finale=original.filter(e=>e.week==='Final');
    opening.forEach(e=>out.push(e));
    weeks.forEach(week=>{
      const evs=original.filter(e=>e.week===week);
      const hoh=evs.find(e=>e.type==='hoh');
      const noms=evs.find(e=>e.type==='nominations');
      const picked=evs.find(e=>e.type==='pov-players');
      const pov=evs.find(e=>e.type==='veto');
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
    s.liveFeeds={enabled:true,weekModel:'Thursday-to-Thursday',timezone:'BBT',dailyPageMode:true,version:2};
    return s;
  };
  window.LiveFeeds=LiveFeeds;
})();
