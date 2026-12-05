/*
 * BIG BROTHER 19 — STORY LEDGER (Story Mode only)
 *
 * The ledger records what happened (facts), who feels what about whom (threads)
 * and which promises exist (deals). The narrator reads it; the capped lever
 * `bias()` feeds it back into a few decisions when "story influence" is on.
 *
 * Rules that keep it safe:
 *  - Simulator Mode never builds a ledger (s.story stays null).
 *  - The ledger never calls Math.random, so it cannot perturb the main stream.
 *  - Every thread is owned by the houseguest who feels it, and a thread only exists
 *    if that houseguest could know the cause (knowledge gating).
 *  - bias() is clamped to +/-CAP score points and decays week by week.
 */
(function(){
  const CAP=8;
  const DEAL_TYPES=["safety","vote","final2","veto","target","info"];
  const DEAL_LABEL={safety:"Safety deal",vote:"Voting deal",final2:"Final 2 deal",veto:"Veto deal",target:"Shared target",info:"Information swap"};
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const hg=(s,id)=>s.houseguests.find(h=>h.id===id);
  const nm=(s,id)=>{const h=hg(s,id);return h?(h.displayName||h.firstName):"?";};

  function isStory(s){return s&&s.settings&&s.settings.mode==="story";}
  function influenceOn(s){return isStory(s)&&s.story&&s.settings.influence!==false;}

  function blank(){return {facts:[],threads:[],deals:[],weekIndex:0,notes:{},why:{}};}

  // Called by the season engine at the start of a simulation.
  function begin(s){
    if(!isStory(s)){s.story=null;return;}
    const st=blank();
    (s.storySetup?.deals||[]).forEach((d,i)=>st.deals.push({id:d.id||`deal-${i+1}`,type:d.type||"vote",aId:d.aId,bId:d.bId,secret:!!d.secret,fromWeek:Number(d.fromWeek)||1,toWeek:Number(d.toWeek)||99,note:d.note||"",status:"active",setup:true}));
    // Setup relationships and alliances seed opening threads.
    const rels=s.relationships||{};
    Object.keys(rels).forEach(a=>Object.keys(rels[a]).forEach(b=>{
      const r=rels[a][b];
      const warm=(Number(r.friendship)+Number(r.trust)+Number(r.loyalty))/3;
      if(warm>=75)addThread(st,{kind:"bond",aId:a,bId:b,weight:2,week:0,why:"history",setup:true});
      if(Number(r.rivalry)>=45)addThread(st,{kind:"grudge",aId:a,bId:b,weight:2,week:0,why:"history",setup:true});
    }));
    (s.alliances||[]).forEach(al=>{
      if(!al.custom&&!al.setup)return;
      st.facts.push({id:st.facts.length+1,week:0,kind:"alliance",actors:al.memberIds.slice(),visibility:al.secret?"private":"public",knownBy:al.memberIds.slice(),text:`${al.name} is an ${al.secret?"secret ":""}alliance.`});
    });
    s.story=st;
  }

  function addThread(st,t){
    if(t.aId===t.bId)return null;
    const ex=st.threads.find(x=>x.kind===t.kind&&x.aId===t.aId&&x.bId===t.bId&&x.status!=="closed");
    if(ex){ex.weight=Math.round(clamp(ex.weight+t.weight,0,6)*100)/100;ex.week=t.week;ex.why=t.why||ex.why;if(t.inc)ex.inc=true;return ex;}
    const n={id:st.threads.length+1,status:"open",...t,weight:clamp(t.weight,0,6)};st.threads.push(n);return n;
  }
  function addFact(st,f){const r={id:st.facts.length+1,src:st._src||null,...f};st.facts.push(r);return r;}

  function dealBetween(st,a,b,type){return st.deals.find(d=>d.status==="active"&&(!type||d.type===type)&&((d.aId===a&&d.bId===b)||(d.aId===b&&d.bId===a)));}
  function breakDeal(s,st,d,breakerId,week,why){
    d.status="broken";d.brokenBy=breakerId;d.brokenWeek=week;
    const victim=d.aId===breakerId?d.bId:d.aId;
    addFact(st,{week,kind:"deal-broken",actors:[breakerId,victim],visibility:"private",knownBy:[breakerId,victim],dealId:d.id,text:`${nm(s,breakerId)} breaks the ${DEAL_LABEL[d.type].toLowerCase()} with ${nm(s,victim)} (${why}).`});
    addThread(st,{kind:"grudge",aId:victim,bId:breakerId,weight:4,week,why:"broken-deal"});
  }
  function keepDeal(s,st,d,week,why){
    if(d.status!=="active")return;d.keptCount=(d.keptCount||0)+1;
    addFact(st,{week,kind:"deal-kept",actors:[d.aId,d.bId],visibility:"private",knownBy:[d.aId,d.bId],dealId:d.id,text:`${nm(s,d.aId)} and ${nm(s,d.bId)} honor their ${DEAL_LABEL[d.type].toLowerCase()} (${why}).`});
    addThread(st,{kind:"bond",aId:d.aId,bId:d.bId,weight:1,week,why:"kept-deal"});
    addThread(st,{kind:"bond",aId:d.bId,bId:d.aId,weight:1,week,why:"kept-deal"});
  }


  /* ---------- "why" notes: computed from the state at the moment of the event, no randomness ---------- */
  const RV=(s,a,b)=>(s.relationships&&s.relationships[a]&&s.relationships[a][b])||{};
  function alsOf(s,wk){return (s.alliances||[]).concat(s.feedAlliances||[]).filter(al=>al.active!==false&&(!al.formedWeek||wk>=al.formedWeek));}
  function sharedAl(s,a,b,wk){return alsOf(s,wk).find(al=>(al.memberIds||[]).includes(a)&&(al.memberIds||[]).includes(b))||null;}
  function winsOf(s,id){return (s.history||[]).filter(x=>(x.type==="hoh"||x.type==="pov"||x.type==="hoh-de"||x.type==="pov-de")&&x.winnerId===id).length;}
  function reasonsFor(s,st,hoh,nid,wk,pawn){
    const out=[];const r=RV(s,hoh,nid),back=RV(s,nid,hoh);
    const al=sharedAl(s,hoh,nid,wk);
    if(pawn)out.push({k:"pawn",t:`${nm(s,nid)} was never the real target; the name on the block was there to keep the nominations believable`});
    const g=(st.threads||[]).find(x=>x.status==="open"&&x.aId===hoh&&x.bId===nid&&x.weight>=1.5&&x.kind==="grudge");
    if(g)out.push({k:"grudge",t:`${nm(s,hoh)} was still holding on to a grudge against ${nm(s,nid)}`});
    if(Number(r.rivalry||0)>=55)out.push({k:"rival",t:`the two had been rubbing each other the wrong way`});
    else if(Number(r.trust||50)<45)out.push({k:"trust",t:`${nm(s,hoh)} simply did not trust ${nm(s,nid)}`});
    else if(Number(r.friendship||50)<45)out.push({k:"friend",t:`${nm(s,hoh)} had never really clicked with ${nm(s,nid)}`});
    const w=winsOf(s,nid);
    if(w>=2)out.push({k:"threat",t:`${nm(s,nid)} had already won ${w} competitions and was starting to look like a threat to keep winning`});
    const hal=alsOf(s,wk).find(a=>(a.memberIds||[]).includes(hoh));
    if(hal&&!al&&!pawn)out.push({k:"outside",t:`${nm(s,nid)} sat outside ${hal.name}, so putting ${nm(s,nid)} up did not cost ${nm(s,hoh)} any votes from the alliance`});
    if(al&&!pawn)out.push({k:"inside",t:`it was a hard choice, since both belonged to ${al.name}`});
    {const alive=(s.houseguests||[]).filter(h=>h.active&&h.id!==hoh);
     const wm=h=>{const q=RV(s,hoh,h.id);return Number(q.friendship||50)+Number(q.trust||50)*.8-Number(q.rivalry||0)*.6;};
     const sorted=alive.slice().sort((a,b)=>wm(a)-wm(b));const pos=sorted.findIndex(h=>h.id===nid);
     if(pos>=0&&pos<Math.ceil(alive.length*.35))out.push({k:"cold",t:`${nm(s,hoh)} felt less close to ${nm(s,nid)} than to most of the house`});
     const sc=h=>{const r0=h.ratings||{};return Number(r0.physical||50)+Number(r0.mental||50)+Number(r0.strategic||50);};
     const top=alive.slice().sort((a,b)=>sc(b)-sc(a)).slice(0,3).map(h=>h.id);
     if(top.includes(nid))out.push({k:"strong",t:`${nm(s,nid)} was one of the strongest players left, and ${nm(s,hoh)} wanted that gone before the competitions got harder`});
     const prior=(s.history||[]).filter(x=>x.type==="nominations"&&(x.nomineeIds||[]).includes(nid)).length;
     if(prior>=2)out.push({k:"again",t:`${nm(s,nid)} had been on the block before and the house had come to see ${nm(s,nid)} as an easy name to put up`});}
    if(Number(back.friendship||50)>=65&&!al)out.push({k:"soft",t:`${nm(s,nid)} considered ${nm(s,hoh)} a friend and was blindsided`});
    return out;
  }
  function note(st,e,kind,items,extra){st.why=st.why||{};st._wn=(st._wn||0)+1;e._wid="w"+st._wn;st.why[e._wid]=Object.assign({kind,items},extra||{});}
  function whyNoms(s,st,e,wk){
    const hoh=e.hohId;const ids=e.hohNomineeIds||e.nomineeIds||[];
    const per=ids.map(nid=>({id:nid,rs:reasonsFor(s,st,hoh,nid,wk,e.backdoorPlanActive&&e.backdoorTargetId&&nid!==e.backdoorTargetId)}));
    const hal=alsOf(s,wk).find(a=>(a.memberIds||[]).includes(hoh));
    note(st,e,"noms",per,{hoh,alliance:hal?hal.name:null,backdoor:e.backdoorPlanActive?e.backdoorTargetId:null,cleared:null});
  }
  function whyVeto(s,st,e,wk){
    const P=e.winnerId,noms=(e.snapshot&&e.snapshot.nominees)||[];const items=[];
    if(e.vetoUsed&&e.savedId){
      if(e.savedId===P)items.push(`${nm(s,P)} used the veto to take ${nm(s,P)}'s own name off the block, which is what nearly every veto winner does.`);
      else{
        const al=sharedAl(s,P,e.savedId,wk),r=RV(s,P,e.savedId);
        if(al)items.push(`${nm(s,e.savedId)} and ${nm(s,P)} were in ${al.name} together, and ${nm(s,P)} was not going to let an ally go out.`);
        else if(Number(r.friendship||50)>=60)items.push(`${nm(s,P)} counted ${nm(s,e.savedId)} as a real friend and decided that was worth the risk.`);
        else items.push(`${nm(s,P)} wanted the goodwill that comes from saving ${nm(s,e.savedId)}.`);
        if(e.replacementId)items.push(`That forced ${nm(s,e.hohId)} to name a replacement, and ${nm(s,e.replacementId)} was the best fit for the plan: ${(reasonsFor(s,st,e.hohId,e.replacementId,wk,false)[0]||{t:"a name that kept the target in danger"}).t}.`);
      }
    }else{
      const ally=noms.find(n=>sharedAl(s,P,n,wk)||Number(RV(s,P,n).friendship||50)>=65);
      if(P===e.hohId)items.push(`Holding both the crown and the veto, ${nm(s,P)} had no reason to take apart the plan that put the nominees up in the first place.`);
      else if(ally&&ally!==P)items.push(`${nm(s,P)} held the veto back even though ${nm(s,ally)} was on the block. A veto use would have meant crossing ${nm(s,e.hohId)} or breaking up the plan, and ${nm(s,P)} judged ${nm(s,ally)} to be safe enough.`);
      else items.push(`${nm(s,P)} saw no reason to spend the veto: neither nominee was close enough to ${nm(s,P)} to be worth the fallout with ${nm(s,e.hohId)}.`);
    }
    note(st,e,"veto",items);
  }
  function whyEvict(s,st,e,wk){
    const ev=e.evictedId,votes=e.votes||[];const keep=(e.nomineeIds||[]).find(x=>x!==ev);
    const against=votes.filter(v=>v.targetId===ev),other=votes.filter(v=>v.targetId!==ev);
    const blocs={};alsOf(s,wk).forEach(al=>{const n=against.filter(v=>(al.memberIds||[]).includes(v.voterId)).length;if(n>=3)blocs[al.name]=n;});
    const bloc=Object.keys(blocs).sort((x,y)=>blocs[y]-blocs[x])[0];
    const cross=against.filter(v=>keep&&Number(RV(s,v.voterId,ev).friendship||50)>=Number(RV(s,v.voterId,keep).friendship||50));
    const friendsOfEv=against.filter(v=>Number(RV(s,v.voterId,ev).friendship||50)>=65).map(v=>v.voterId);
    note(st,e,"evict",[],{ev,keep,against:against.map(v=>v.voterId),other:other.map(v=>v.voterId),bloc:bloc||null,blocN:bloc?blocs[bloc]:0,friendsOfEv,swing:cross.map(v=>v.voterId)});
  }


  /* ---------- house incidents: fights and comfort that change the game (deterministic, no RNG) ---------- */
  function h32(str){let h=2166136261;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;}
  function bestAlly(s,id,ex,alive){
    let best=null,bv=-1e9;
    alive.forEach(o=>{if(o===id||ex.includes(o))return;const q=RV(s,id,o);const v=Number(q.friendship||50)+Number(q.trust||50)*.8+Number(q.loyalty||50)*.4-Number(q.rivalry||0)*.6+(h32(id+o)*3);if(v>bv){bv=v;best=o;}});
    return best;
  }
  function incidents(s,st,e,wk){
    const dbl=(window.BB19_CONFIG&&window.BB19_CONFIG.doubleEvictionWeeks)||[];
    if(e.phase==='double-eviction'||dbl.includes(wk)||(s.houseguests||[]).filter(h=>h.active).length<=5)return;
    const seed=String(s.seedUsed||s.settings&&s.settings.seed||"x");
    const alive=(s.houseguests||[]).filter(h=>h.active).map(h=>h.id);
    st.fights=st.fights||{};
    // one fight per week at most, from the strongest open grudge between two people still in the house
    const g=st.threads.filter(x=>x.kind==="grudge"&&x.status==="open"&&x.weight>=2.5&&alive.includes(x.aId)&&alive.includes(x.bId)&&x.why!=="fight")
      .filter(x=>wk-(st.fights[[x.aId,x.bId].sort().join("|")]||-9)>=3).sort((a,b)=>b.weight-a.weight);
    for(const x of g){
      if(h32(seed+":fight:"+wk+":"+x.aId+x.bId)>=Math.min(.5,.1*x.weight))continue;
      const A=x.aId,B=x.bId,C=bestAlly(s,A,[B],alive),D=bestAlly(s,B,[A,C],alive);
      if(!C||!D)continue;
      st.fights[[A,B].sort().join("|")]=wk;
      const al=sharedAl(s,A,B,wk);if(al)al.strained=wk;
      addThread(st,{kind:"grudge",aId:A,bId:B,weight:2,week:wk,why:"fight",inc:true});
      addThread(st,{kind:"grudge",aId:B,bId:A,weight:2.5,week:wk,why:"fight",inc:true});
      addThread(st,{kind:"bond",aId:C,bId:A,weight:1,week:wk,why:"took-side",inc:true});
      addThread(st,{kind:"bond",aId:D,bId:B,weight:1,week:wk,why:"took-side",inc:true});
      addThread(st,{kind:"grudge",aId:C,bId:B,weight:1,week:wk,why:"took-side",inc:true});
      addThread(st,{kind:"grudge",aId:D,bId:A,weight:1,week:wk,why:"took-side",inc:true});
      addFact(st,{week:wk,kind:"fight",actors:[A,B,C,D],visibility:"public",knownBy:"all",text:`${nm(s,A)} and ${nm(s,B)} have a blow-up fight; ${nm(s,C)} backs ${nm(s,A)} and ${nm(s,D)} backs ${nm(s,B)}.`,whyKey:x.why});
      break;
    }
    // comfort for someone hurt by the week's events
    const hurt=st.threads.filter(x=>x.kind==="grudge"&&x.status==="open"&&x.weight>=2&&alive.includes(x.aId)&&["nominated","voted-out-friend","replacement","broken-deal"].includes(x.why)&&x.week>=wk-1&&x.week<=wk);
    for(const x of hurt){
      if(h32(seed+":comfort:"+wk+":"+x.aId)>=.4)continue;
      const F=bestAlly(s,x.aId,[x.bId],alive);if(!F)continue;
      addThread(st,{kind:"bond",aId:x.aId,bId:F,weight:1.8,week:wk,why:"comfort",inc:true});
      addThread(st,{kind:"bond",aId:F,bId:x.aId,weight:1.2,week:wk,why:"comfort",inc:true});
      {const key=[x.aId,F].sort().join("|");st.comforts=st.comforts||{};st.comforts[key]=(st.comforts[key]||0)+1;
       const made=(s.feedAlliances||[]).filter(a=>a.born==="comfort").length;
       if(isStory(s)&&st.comforts[key]>=2&&made<2&&!sharedAl(s,x.aId,F,wk)){
         const G=bestAlly(s,F,[x.aId,x.bId],alive);
         if(G){s.feedAlliances=s.feedAlliances||[];const nmz=["The Late Night Crew","The Kitchen Table","The Understudies"][made];
           const al={id:"feed-c"+(s.feedAlliances.length),name:nmz,memberIds:[x.aId,F,G],formedWeek:wk,active:true,strength:"solid",secret:false,feed:true,born:"comfort"};
           s.feedAlliances.push(al);
           addFact(st,{week:wk,kind:"new-alliance",actors:[x.aId,F,G],visibility:"private",knownBy:[x.aId,F,G],text:`${nm(s,x.aId)}, ${nm(s,F)} and ${nm(s,G)} form ${nmz}.`,name:nmz});}}}
      addFact(st,{week:wk,kind:"comfort",actors:[x.aId,F],about:[x.bId],visibility:"private",knownBy:[x.aId,F],text:`${nm(s,F)} comforts ${nm(s,x.aId)}.`,whyKey:x.why});
      break;
    }
  }

  // The season engine's log() calls this for every event (Story Mode only).
  function observe(s,e){
    const st=s.story;if(!st)return;
    st._src=e.type;
    const wk=typeof e.week==="number"?e.week:99;
    if(wk!==st.weekIndex&&typeof e.week==="number"){
      st.weekIndex=wk;
      st.threads.forEach(t=>{if(t.status==="open"&&t.week<wk){t.weight=Math.round(t.weight*0.85*100)/100;if(t.weight<0.4)t.status="closed";}});
      st.deals.forEach(d=>{if(d.status==="active"&&wk>d.toWeek)d.status="expired";});
    }
    switch(e.type){
      case "nominations":{
        whyNoms(s,st,e,wk);
        if(e.phase!=='premiere'&&st.incWeek!==wk){st.incWeek=wk;incidents(s,st,e,wk);}
        if(e.backdoorPlanActive&&e.backdoorTargetId&&e.hohId){
          const seed0=String(s.seedUsed||(s.settings&&s.settings.seed)||"x"),al0=(s.houseguests||[]).filter(h=>h.active).map(h=>h.id);
          const T0=e.backdoorTargetId,H0=e.hohId;
          if(al0.includes(T0)&&h32(seed0+":leak:"+wk+T0)<.4){
            const L0=bestAlly(s,T0,[H0],al0);
            if(L0){
              addThread(st,{kind:"grudge",aId:T0,bId:H0,weight:3,week:wk,why:"leaked-plan",inc:true});
              addThread(st,{kind:"bond",aId:T0,bId:L0,weight:1.5,week:wk,why:"warned",inc:true});
              addFact(st,{week:wk,kind:"leak",actors:[L0,T0,H0],visibility:"private",knownBy:[L0,T0],text:`${nm(s,L0)} warns ${nm(s,T0)} about ${nm(s,H0)}'s plan.`});
            }
          }
        }
        const hoh=e.hohId;(e.hohNomineeIds||e.nomineeIds||[]).forEach(nid=>{
          addFact(st,{week:wk,kind:"nominated",actors:[hoh],about:[nid],visibility:"public",knownBy:"all",eventId:e.id,text:`${nm(s,hoh)} nominates ${nm(s,nid)}.`});
          addThread(st,{kind:"grudge",aId:nid,bId:hoh,weight:2,week:wk,why:"nominated"});
          const d=dealBetween(st,hoh,nid,"safety");if(d&&wk>=d.fromWeek)breakDeal(s,st,d,hoh,wk,"nominated a safe partner");
        });
        break;}
      case "veto-ceremony":{
        whyVeto(s,st,e,wk);
        if(e.vetoUsed&&e.savedId){
          addFact(st,{week:wk,kind:"veto-save",actors:[e.winnerId],about:[e.savedId],visibility:"public",knownBy:"all",eventId:e.id,text:`${nm(s,e.winnerId)} uses the veto on ${nm(s,e.savedId)}.`});
          addThread(st,{kind:"debt",aId:e.savedId,bId:e.winnerId,weight:2.5,week:wk,why:"veto-save"});
          const d=dealBetween(st,e.winnerId,e.savedId,"veto");if(d)keepDeal(s,st,d,wk,"veto used");
          if(e.replacementId&&e.hohId)addThread(st,{kind:"grudge",aId:e.replacementId,bId:e.hohId,weight:2.5,week:wk,why:"replacement"});
        }else{
          (e.snapshot?.nominees||[]).forEach(nid=>{const d=dealBetween(st,e.winnerId,nid,"veto");if(d)breakDeal(s,st,d,e.winnerId,wk,"held the veto back");});
        }
        break;}
      case "eviction":{
        whyEvict(s,st,e,wk);
        const ev=e.evictedId;
        addFact(st,{week:wk,kind:"evicted",actors:[],about:[ev],visibility:"public",knownBy:"all",eventId:e.id,text:`${nm(s,ev)} is evicted.`});
        (e.votes||[]).forEach(v=>{
          if(v.targetId!==ev)return;
          // The evicted houseguest and their allies hear how everybody voted.
          addThread(st,{kind:"grudge",aId:ev,bId:v.voterId,weight:2,week:wk,why:"voted-out"});
          const d=dealBetween(st,v.voterId,ev,"vote");if(d)breakDeal(s,st,d,v.voterId,wk,"voted against the partner");
        });
        (e.votes||[]).forEach(v=>{
          if(v.targetId===ev)return;
          const d=dealBetween(st,v.voterId,v.targetId,"vote");
          // Partners who voted to keep the same person keep their deal alive.
          if(d)keepDeal(s,st,d,wk,"voted to keep the partner");
        });
        (s.houseguests||[]).forEach(h=>{if(!h.active||h.id===ev)return;
          const rr=s.relationships?.[h.id]?.[ev];if(rr&&(Number(rr.friendship)>=70)){
            (e.votes||[]).filter(v=>v.targetId===ev).forEach(v=>{if(v.voterId!==h.id)addThread(st,{kind:"grudge",aId:h.id,bId:v.voterId,weight:1,week:wk,why:"voted-out-friend"});});}});
        break;}
      case "friendship-bracelets":
        (e.recipientIds||[]).forEach(rid=>addThread(st,{kind:"debt",aId:rid,bId:e.winnerId,weight:2,week:0,why:"bracelet"}));
        addFact(st,{week:0,kind:"bracelets",actors:[e.winnerId],about:e.recipientIds||[],visibility:"public",knownBy:"all",eventId:e.id,text:`${nm(s,e.winnerId)} gives out the first immunity picks.`});
        break;
      case "tree-power":
        if(e.targetId)addThread(st,{kind:"debt",aId:e.targetId,bId:e.winnerId,weight:2,week:wk,why:"save-a-friend"});
        break;
      case "final-decision":{
        const fh=e.hohId,pick=(e.finalistIds||[]).find(x=>x!==fh);
        st.deals.forEach(d=>{if(d.status==="expired"||d.type!=="final2")return;
          if(d.aId!==fh&&d.bId!==fh)return;const partner=d.aId===fh?d.bId:d.aId;
          if(partner===pick)keepDeal(s,st,{...d,status:"active"},"Final","took them to the end");
          else breakDeal(s,st,d,fh,"Final","left the partner out of the final 2");});
        break;}
      case "swap":
        addFact(st,{week:1,kind:"swap",actors:[e.winnerId],about:[e.evictedId],visibility:"public",knownBy:"all",eventId:e.id,text:`${nm(s,e.winnerId)} swaps into the game as ${nm(s,e.evictedId)} leaves.`});
        break;
      case "have-nots":
        addFact(st,{week:wk,kind:"have-nots",actors:[],about:e.haveNotIds||[],visibility:"public",knownBy:"all",eventId:e.id,text:`Have-Nots: ${(e.haveNotIds||[]).map(i=>nm(s,i)).join(", ")}.`});
        break;
      default:break;
    }
  }

  // Capped decision lever. a is the decider, b is the houseguest being judged.
  // Positive = a is more favourable to b. Only things a personally knows count.
  function bias(s,aId,bId){
    if(!isStory(s)||!s.story)return 0;
    const full=influenceOn(s);
    const st=s.story;let v=0;
    for(const t of st.threads){
      if(t.status==="closed"||t.aId!==aId||t.bId!==bId)continue;
      if(!full&&!t.inc)continue;
      if(t.kind==="grudge")v-=t.weight*1.6;
      else if(t.kind==="bond")v+=t.weight*1.4;
      else if(t.kind==="debt")v+=t.weight*1.2;
    }
    for(const d of (full?st.deals:[])){
      if(d.status!=="active")continue;
      const wk=typeof s.week==="number"?s.week:99;if(wk<d.fromWeek)continue;
      if(!((d.aId===aId&&d.bId===bId)||(d.aId===bId&&d.bId===aId)))continue;
      v+=d.type==="target"?0:(d.type==="info"?1:4);
    }
    const sh=(!full?[]:(s.alliances||[])).filter(al=>al.active!==false&&al.memberIds.includes(aId)&&al.memberIds.includes(bId));
    sh.forEach(al=>{const str=Number(al.strength)||3;v+=(str-3)*1.5;});
    const wk2=typeof s.week==="number"?s.week:99,SW={strong:4,solid:3.5,loose:2.5};
    (!full?[]:(s.feedAlliances||[])).filter(al=>al.active!==false&&wk2>=(al.formedWeek||1)&&al.memberIds.includes(aId)&&al.memberIds.includes(bId)).forEach(al=>{v+=((SW[al.strength]||3)-3)*1.5+1;});
    return clamp(v,-CAP,CAP);
  }

  // Compact digest used by the UI and the narrator.
  function summary(s){
    const st=s.story;if(!st)return null;
    return {facts:st.facts.length,threads:st.threads.filter(t=>t.status==="open").length,deals:st.deals.length,
      kept:st.deals.reduce((n,d)=>n+(d.keptCount||0),0),broken:st.deals.filter(d=>d.status==="broken").length};
  }

  window.StoryLedger={CAP,DEAL_TYPES,DEAL_LABEL,begin,observe,bias,summary,isStory,influenceOn};
})();
