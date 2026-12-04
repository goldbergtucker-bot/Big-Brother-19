/*
 * BIG BROTHER 19 — OFFLINE NARRATOR (Story Mode)
 *
 * Reads the story ledger after the season has been simulated and weaves
 * continuity entries into the daily live-feed pages: reactions to nominations,
 * veto saves, evictions, kept and broken deals, grudges, debts, alliances and
 * backstories. Uses its own seeded RNG (never Math.random) so it cannot change
 * the game, and only narrates what the speaker could actually know.
 *
 * An optional AI adapter (off by default) may rewrite entry text; offline
 * text is always the fallback. See Narrator.setAdapter().
 */
(function(){
  const DAYS=['Thursday','Friday','Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday-pre-eviction'];
  let adapter=null;

  function rngFor(seed){const SE=window.SeasonEngine;return SE.mulberry32(SE.hashSeed(String(seed)+':narrator'));}
  const hgOf=(s,id)=>s.houseguests.find(h=>h.id===id);
  const nm=(s,id)=>{const h=hgOf(s,id);return h?(h.displayName||h.firstName):'Someone';};
  const timeLabel=minute=>{const h=Math.floor(minute/60)%24,m=minute%60,ap=h>=12?'PM':'AM',hr=h%12||12;return `${hr}:${String(m).padStart(2,'0')} ${ap} BBT`;};
  const pickFrom=(r,a)=>a[Math.floor(r()*a.length)];

  // ---- text banks (names only, so grammar never depends on pronouns) ----
  const T={
    nominated:[
      (a,b,c)=>`${b} pulls ${c} aside in the bedroom to talk about being nominated by ${a}. ${b} says the nomination changes how things look going forward.`,
      (a,b,c)=>`${c} reassures ${b} after ${a}'s nominations. ${b} admits it stings and wonders who was really behind the decision.`,
      (a,b,c)=>`${b} spends the afternoon going over the nominations with ${c}, trying to work out whether ${a} can be talked out of it.`,
      (a,b,c)=>`${b} keeps a brave face around the house, but tells ${c} that ${a}'s decision has changed how ${b} sees the game.`
    ],
    vetoSave:[
      (a,b,c)=>`${b} thanks ${a} for using the Power of Veto. ${c} overhears and files the moment away as a sign of who ${a} is working with.`,
      (a,b)=>`${b} tells ${a} quietly that the veto save will not be forgotten when it is time to vote.`,
      (a,b,c)=>`${c} notices how relieved ${b} looks after ${a}'s veto decision and wonders what ${b} promised in return.`
    ],
    evicted:[
      (a,b,c,ev)=>`${a} replays the eviction vote with ${c} in the kitchen. ${a} has not forgotten that ${b} voted to send ${ev} out.`,
      (a,b,c,ev)=>`${c} and ${a} go over the vote that sent ${ev} home. ${a} says ${b}'s vote told ${a} everything about where ${b} stands.`
    ],
    dealBroken:[
      (a,b)=>`${a} confronts ${b} in the storage room about the deal between them. ${a} says the promise was broken and trust will be hard to rebuild.`,
      (a,b,c)=>`${a} tells ${c} that ${b} went back on their agreement. ${a} says nothing about it will stay quiet for long.`
    ],
    dealKept:[
      (a,b)=>`${a} and ${b} check in on their deal. Both agree it has held up so far and that they should keep each other close.`,
      (a,b)=>`${b} reminds ${a} that the agreement between them is still on. ${a} says it is the one thing in the house that has not changed.`
    ],
    grudge:[
      (a,b,c,why)=>`${a} vents to ${c} about ${b}. ${why?`${a} points back to ${why}, and says it is not forgotten.`:`${a} says the tension between them keeps building.`}`,
      (a,b,c,why)=>`${a} tells ${c} that ${b} cannot be trusted. ${why?`The reason, according to ${a}: ${why}.`:`${a} says the relationship has been going downhill.`}`,
      (a,b,c,why)=>`${a} and ${c} compare notes on ${b}. ${a} says the next time ${b} is in trouble, ${a} will remember${why?` ${why}`:''}.`
    ],
    bond:[
      (a,b,c,why)=>`${a} tells ${c} that ${b} is the person ${a} trusts most in the house${why&&why!=='history'?` (${why})`:''}.`,
      (a,b)=>`${a} and ${b} sit together on the couch and talk about how much the bond between them has helped in this game.`
    ],
    debt:[
      (a,b,c,why)=>`${a} tells ${c} that ${a} owes ${b} after ${why}, and says ${a} intends to return the favor.`,
      (a,b)=>`${a} reminds ${b} that ${a} remembers who looked out for ${a} when it mattered.`
    ],
    backstory:[
      (a,b,c,note)=>`${a} and ${b} talk about their history together: ${note}`,
      (a,b,c,note)=>`${b} brings up the past with ${a}. ${note}`
    ],
    alliance:[
      (names,name)=>`${names} meet quietly to talk through ${name} and what the group needs to do next.`
    ],
    slop:[
      (a)=>`${a} complains about another week on slop and daydreams about real food.`,
      (a)=>`${a} jokes that the Have-Not room is the only place with no privacy and no breakfast.`
    ],
    golden:[
      (a,item)=>`${a} shows off the ${item} and wonders whether it will matter to anyone else.`
    ],
    nap:[
      (a)=>`${a} gets a warning for dozing off during curfew and laughs it off to the rest of the house.`
    ]
  };

  function present(s,recIndex,aliveCache){
    // houseguests still in the house at this point of the history
    if(aliveCache.has(recIndex))return aliveCache.get(recIndex);
    const gone=new Set();
    for(let i=0;i<recIndex;i++){const e=s.history[i];if(e.type==='eviction'&&e.evictedId)gone.add(e.evictedId);if(e.type==='self-eviction'&&e.selfEvictedId)gone.add(e.selfEvictedId);if(e.type==='swap'&&e.evictedId)gone.add(e.evictedId);}
    const alive=s.houseguests.filter(h=>!gone.has(h.id)&&!(h.slot===17&&false)).map(h=>h.id);
    aliveCache.set(recIndex,alive);return alive;
  }
  function confidant(s,r,aId,alive,exclude){
    let best=null,bv=-1;
    alive.forEach(id=>{
      if(id===aId||exclude.includes(id))return;
      const rr=s.relationships?.[aId]?.[id]||{};
      const v=Number(rr.friendship||50)+Number(rr.trust||50)+r()*8;
      if(v>bv){bv=v;best=id;}
    });
    return best;
  }
  function freeMinute(r,items){
    const real=items.filter(i=>i.kind!=='feed-break');
    if(!real.length)return null;
    const lo=Math.min(...real.map(i=>i.minute)),hi=Math.max(...real.map(i=>i.minute));
    for(let k=0;k<40;k++){
      const m=lo+Math.floor(r()*Math.max(1,hi-lo));
      if(items.every(i=>Math.abs(i.minute-m)>=11))return m;
    }
    return null;
  }

  function scheduleFor(fact){
    const w=fact.week;
    switch(fact.kind){
      case 'nominated':return {week:w,min:2,max:3};
      case 'veto-save':return {week:w,min:5,max:7};
      case 'evicted':return {week:w+1,min:0,max:1};
      case 'deal-broken':
      case 'deal-kept':
        if(fact.src==='nominations')return {week:w,min:2,max:4};
        if(fact.src==='veto-ceremony')return {week:w,min:5,max:7};
        if(fact.src==='final-decision')return null;
        return {week:w+1,min:0,max:2};
      case 'backstory':return {week:Math.max(1,w+1),min:1,max:5,once:true};
      case 'alliance':return {week:1,min:2,max:4,once:true};
      default:return null;
    }
  }

  function textFor(s,r,job){
    const f=job.fact;
    const bank=T[job.bank];const tpl=pickFrom(r,bank);
    return tpl(...job.args);
  }

  function apply(s){
    const st=s.story;if(!st||!window.SeasonEngine?.mulberry32)return s;
    const r=rngFor(s.seedUsed||'story');
    const recs=s.history.map((e,i)=>({e,i})).filter(x=>x.e.type==='live-feed-day');
    if(!recs.length){s.storyNarration={entries:0,adapter:!!adapter};return s;}
    const aliveCache=new Map();
    // 1. Build reaction jobs from facts.
    const jobs=[];
    st.facts.forEach(f=>{
      const sch=scheduleFor(f);if(!sch)return;
      if(f.kind==='nominated'){
        const a=f.actors[0],b=f.about[0];jobs.push({fact:f,sch,bank:'nominated',who:[b,a],args:[nm(s,a),nm(s,b),null],owner:b,other:a});
      }else if(f.kind==='veto-save'){
        const a=f.actors[0],b=f.about[0];if(a!==b)jobs.push({fact:f,sch,bank:'vetoSave',who:[b,a],args:[nm(s,a),nm(s,b),null],owner:b,other:a});
      }else if(f.kind==='evicted'){
        const ev=f.about[0];
        const votes=(s.history.find(e=>e.type==='eviction'&&e.id===f.eventId)||{}).votes||[];
        const against=votes.filter(v=>v.targetId===ev).map(v=>v.voterId);
        // the evicted houseguest's closest remaining friend reacts to someone who voted against them
        let bestFriend=null,bv=-1;
        s.houseguests.forEach(h=>{if(h.id===ev||against.includes(h.id))return;const v=Number(s.relationships?.[h.id]?.[ev]?.friendship||50);if(v>bv){bv=v;bestFriend=h.id;}});
        if(bestFriend&&against.length&&bv>=60){const b=against[Math.floor(r()*against.length)];jobs.push({fact:f,sch,bank:'evicted',who:[bestFriend],args:[nm(s,bestFriend),nm(s,b),null,nm(s,ev)],owner:bestFriend,other:b,evictedId:ev});}
      }else if(f.kind==='deal-broken'){
        const victim=f.actors[1],breaker=f.actors[0];jobs.push({fact:f,sch,bank:'dealBroken',who:[victim,breaker],args:[nm(s,victim),nm(s,breaker),null],owner:victim,other:breaker});
      }else if(f.kind==='deal-kept'){
        jobs.push({fact:f,sch,bank:'dealKept',who:[f.actors[0],f.actors[1]],args:[nm(s,f.actors[0]),nm(s,f.actors[1])],owner:f.actors[0],other:f.actors[1],cooldownKey:'kept:'+(f.dealId||'')});
      }else if(f.kind==='backstory'){
        jobs.push({fact:f,sch,bank:'backstory',who:[f.actors[0],f.actors[1]],args:[nm(s,f.actors[0]),nm(s,f.actors[1]),null,f.text],owner:f.actors[0],other:f.actors[1]});
      }else if(f.kind==='alliance'){
        jobs.push({fact:f,sch,bank:'alliance',who:f.actors.slice(0,4),args:[f.actors.slice(0,4).map(i=>nm(s,i)).join(', '),f.text.split(' is ')[0]],owner:f.actors[0],other:null});
      }
    });
    // flavour from the house-rule events already in history
    s.history.forEach(e=>{
      if(typeof e.week!=='number')return;
      if(e.type==='golden-item')jobs.push({fact:{week:e.week},sch:{week:e.week,min:1,max:6},bank:'golden',who:[e.winnerId],args:[nm(s,e.winnerId),e.item],owner:e.winnerId,other:null});
      if(e.type==='no-napping')jobs.push({fact:{week:e.week},sch:{week:e.week,min:1,max:6},bank:'nap',who:[e.winnerId],args:[nm(s,e.winnerId)],owner:e.winnerId,other:null});
      if(e.type==='have-nots'&&(e.haveNotIds||[]).length)jobs.push({fact:{week:e.week},sch:{week:e.week,min:2,max:6},bank:'slop',who:[e.haveNotIds[0]],args:[nm(s,e.haveNotIds[0])],owner:e.haveNotIds[0],other:null});
    });

    // 2. Walk the days in order, filling each with due jobs plus one ongoing-thread beat.
    let total=0;const usedJobs=new Set();const lastBeat={};
    recs.forEach(({e:rec,i:idx})=>{
      const dayRank=Math.max(0,DAYS.indexOf(rec.day));
      const items=rec.data.feedItems;
      const alive=present(s,idx,aliveCache);
      const cap=3;let added=0;
      const due=jobs.filter(j=>!usedJobs.has(j)&&typeof rec.week==='number'&&(rec.week>j.sch.week||(rec.week===j.sch.week&&dayRank>=j.sch.min))&&rec.week<=j.sch.week+1&&j.who.every(id=>alive.includes(id)));
      due.sort((a,b)=>a.sch.week-b.sch.week);
      for(const j of due){
        if(added>=cap)break;
        if(r()>0.55&&!(rec.week>j.sch.week||dayRank>=j.sch.max))continue;
        const m=freeMinute(r,items);if(m==null)break;
        const args=j.args.slice();
        if(j.bank!=='alliance'&&args[2]===null){const c=confidant(s,r,j.owner,alive,[j.other,j.owner].filter(Boolean));args[2]=c?nm(s,c):'a friend';j.cId=c;}
        const text=textFor(s,r,{...j,args});
        const people=[...new Set([j.owner,...(j.bank==='alliance'?j.who:[j.other]),j.cId].filter(Boolean))].filter(id=>alive.includes(id)).slice(0,4);
        items.push({time:timeLabel(m),minute:m,text,participants:people,kind:'story',location:'Story',storyBank:j.bank});
        usedJobs.add(j);added++;total++;
      }
      // ongoing thread beat: a still-open, heavy thread whose owner and target are both present
      const open=st.threads.filter(t=>t.status==='open'&&t.weight>=2&&alive.includes(t.aId)&&alive.includes(t.bId)&&t.week<=(typeof rec.week==='number'?rec.week:99));
      if(open.length&&added<cap&&r()<0.55){
        const t=pickFrom(r,open);
        const key=t.kind+':'+t.aId+':'+t.bId;
        if((lastBeat[key]??-9)<=dayRankAbs(rec)-6){
          const m=freeMinute(r,items);
          if(m!=null){
            const c=confidant(s,r,t.aId,alive,[t.bId,t.aId]);
            const why=whyText(s,t);
            const bank=t.kind==='grudge'?'grudge':t.kind==='bond'?'bond':'debt';
            const text=pickFrom(r,T[bank])(nm(s,t.aId),nm(s,t.bId),c?nm(s,c):'a friend',why);
            items.push({time:timeLabel(m),minute:m,text,participants:[t.aId,c].filter(Boolean),kind:'story',location:'Story',storyBank:bank});
            lastBeat[key]=dayRankAbs(rec);total++;
          }
        }
      }
      items.sort((a,b)=>a.minute-b.minute);
      rec.data.participants=[...new Set(items.flatMap(x=>x.participants||[]))];
      const note=recapNote(s,st,rec.week);
      if(note)(rec.data.contextNotes=rec.data.contextNotes||[]).push({label:'Story so far',text:note});
    });
    s.storyNarration={entries:total,adapter:!!adapter};
    return s;
  }
  function dayRankAbs(rec){return (typeof rec.week==='number'?rec.week:30)*8+Math.max(0,DAYS.indexOf(rec.day));}
  function whyText(s,t){
    const m={nominated:'being nominated',replacement:'being named as a replacement nominee','broken-deal':'a broken deal','voted-out':'how the vote went','voted-out-friend':'a friend sent home','veto-save':'the veto save',bracelet:'the first Friendship Bracelet','save-a-friend':'the Save a Friend apple','kept-deal':'the deal they kept'};
    return m[t.why]||(t.why&&t.why!=='history'?t.why:'');
  }
  function recapNote(s,st,week){
    if(typeof week!=='number')return '';
    const bits=[];
    const deals=st.deals.filter(d=>d.status==='active'||d.status==='broken');
    const broken=deals.filter(d=>d.status==='broken'&&d.brokenWeek!=null&&(d.brokenWeek<=week||d.brokenWeek==='Final')).slice(0,2);
    broken.forEach(d=>bits.push(`${nm(s,d.brokenBy)} broke the ${window.StoryLedger.DEAL_LABEL[d.type].toLowerCase()} with ${nm(s,d.aId===d.brokenBy?d.bId:d.aId)}`));
    const heavy=st.threads.filter(t=>t.status==='open'&&t.kind==='grudge'&&t.weight>=3&&t.week<=week).sort((a,b)=>b.weight-a.weight).slice(0,2);
    heavy.forEach(t=>bits.push(`${nm(s,t.aId)} holds a grudge against ${nm(s,t.bId)}`));
    return bits.join('; ');
  }

  // ---- Optional AI adapter (off by default; offline text is always the fallback) ----
  // Posts {prompt,max_tokens} to a user-supplied endpoint that returns {text}.
  // Runs AFTER the season is simulated, so it can only change wording, never outcomes.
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

  window.Narrator={apply,rewrite,setAdapter:f=>{adapter=typeof f==='function'?f:null;},hasAdapter:()=>!!adapter};
})();
