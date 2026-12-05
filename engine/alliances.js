/*
 * BIG BROTHER 19 — HOUSE ALLIANCES (both modes)
 * Forms a believable set of alliances as the season starts: one main alliance of
 * 5-7 that comes together in Week 1, then smaller overlapping groups that form in
 * later weeks. They are used by the live feeds (alliance meetings, strategy talk,
 * references) and, in Story Mode with influence on, by the ledger's capped lever.
 * Uses Math.random (seeded by the season engine) so Simulator and Story agree.
 * Alliances you set up yourself (s.alliances) are left alone and still count.
 */
(function(){
  const NAMES=["The Core","The Six Pack","The Committee","The Cookout","The Last Supper","The Wolf Pack","The Safe Room","The Inner Circle","The Round Table","The Back Porch","The Night Shift","The Long Game","The Rowdy Few","The Sunday Club","The Lockbox","The Quiet Ones"];
  const rnd=()=>Math.random();
  const shuffle=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
  const wp=(xs,ws)=>{let r=rnd()*ws.reduce((a,b)=>a+b,0);for(let i=0;i<xs.length;i++){r-=ws[i];if(r<=0)return xs[i];}return xs[xs.length-1];};
  function aff(s,a,b){
    let v=0;
    try{if(window.RelEngine&&window.RelEngine.relationshipBias)v=window.RelEngine.relationshipBias(s,a,b)+window.RelEngine.relationshipBias(s,b,a);}catch(e){v=0;}
    return v+rnd()*14;
  }
  function grow(s,seedIds,size,pool){
    const m=seedIds.slice();
    while(m.length<size){
      const cand=pool.filter(id=>!m.includes(id));if(!cand.length)break;
      let best=null,bs=-1e9;
      cand.forEach(id=>{const sc=m.reduce((t,x)=>t+aff(s,id,x),0)/m.length;if(sc>bs){bs=sc;best=id;}});
      m.push(best);
    }
    return m;
  }
  function form(s){
    s.feedAlliances=[];s.__culture=null;
    const ids=s.houseguests.filter(h=>h.active&&h.slot!==17).map(h=>h.id);
    if(ids.length<8)return;
    const names=shuffle(NAMES);let ni=0;
    const taken=new Set();
    const add=(members,week,strength,secret)=>{
      if(members.length<2)return;
      s.feedAlliances.push({id:"feed-"+s.feedAlliances.length,name:names[ni++%names.length],memberIds:members,formedWeek:week,active:true,strength:strength,secret:!!secret,feed:true});
    };
    // Main alliance: forms in Week 1.
    const size1=wp([5,6,7],[.35,.4,.25]);
    const main=grow(s,[shuffle(ids)[0]],size1,ids);
    main.forEach(id=>taken.add(id));add(main,1,"strong",false);
    // Second alliance: mostly the people the main alliance left out, plus one bridge member.
    const left=ids.filter(id=>!taken.has(id));
    const size2=Math.min(wp([4,5,6],[.35,.45,.2]),left.length+1);
    const a2seed=left.length?left[Math.floor(rnd()*left.length)]:main[0];
    let a2=grow(s,[a2seed],size2-1,left);
    const bridge=shuffle(main).find(id=>!a2.includes(id));if(bridge)a2.push(bridge);
    a2.forEach(id=>taken.add(id));add(a2,2,"solid",false);
    // Third: a trio/quartet of whoever is least connected, forming around Week 3.
    const lone=ids.filter(id=>!taken.has(id));
    const pool3=lone.length>=3?lone:shuffle(ids).slice(0,5);
    const size3=Math.min(wp([3,4],[.55,.45]),pool3.length);
    const a3=grow(s,[pool3[0]],size3,pool3);
    add(a3,3,"loose",true);
    // A tight sub-group inside the main alliance (a "final 3/4" side deal), forming around Week 5.
    const core=grow(s,[main[0]],Math.min(4,main.length),main);
    add(core,5,"strong",true);
    // A cross-house group in the second half.
    const mix=shuffle(ids).slice(0,wp([4,5],[.6,.4]));
    add(mix,7,"loose",false);
  }
  // Members still in the house for a given week, only after the alliance has formed.
  function alive(s,al,week,activeIds){
    if(al.formedWeek&&week<al.formedWeek)return [];
    return al.memberIds.filter(id=>activeIds.includes(id));
  }
  window.Alliances={form,alive};
})();
