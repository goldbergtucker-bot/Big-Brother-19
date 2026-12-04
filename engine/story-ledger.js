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

  function blank(){return {facts:[],threads:[],deals:[],weekIndex:0,notes:{}};}

  // Called by the season engine at the start of a simulation.
  function begin(s){
    if(!isStory(s)){s.story=null;return;}
    const st=blank();
    (s.storySetup?.deals||[]).forEach((d,i)=>st.deals.push({id:d.id||`deal-${i+1}`,type:d.type||"vote",aId:d.aId,bId:d.bId,secret:!!d.secret,fromWeek:Number(d.fromWeek)||1,toWeek:Number(d.toWeek)||99,note:d.note||"",status:"active",setup:true}));
    // Setup relationships and alliances seed opening threads.
    const rels=s.relationships||{};
    Object.keys(rels).forEach(a=>Object.keys(rels[a]).forEach(b=>{
      const r=rels[a][b];
      if(r.note)st.facts.push({id:st.facts.length+1,week:0,kind:"backstory",actors:[a,b],visibility:"private",knownBy:[a,b],text:r.note});
      const warm=(Number(r.friendship)+Number(r.trust)+Number(r.loyalty))/3;
      if(warm>=75)addThread(st,{kind:"bond",aId:a,bId:b,weight:2,week:0,why:r.type&&r.type!=="Unspecified"?r.type:"history"});
      if(Number(r.rivalry)>=45)addThread(st,{kind:"grudge",aId:a,bId:b,weight:2,week:0,why:"history"});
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
    if(ex){ex.weight=Math.round(clamp(ex.weight+t.weight,0,6)*100)/100;ex.week=t.week;ex.why=t.why||ex.why;return ex;}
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
        const hoh=e.hohId;(e.hohNomineeIds||e.nomineeIds||[]).forEach(nid=>{
          addFact(st,{week:wk,kind:"nominated",actors:[hoh],about:[nid],visibility:"public",knownBy:"all",eventId:e.id,text:`${nm(s,hoh)} nominates ${nm(s,nid)}.`});
          addThread(st,{kind:"grudge",aId:nid,bId:hoh,weight:2,week:wk,why:"nominated"});
          const d=dealBetween(st,hoh,nid,"safety");if(d&&wk>=d.fromWeek)breakDeal(s,st,d,hoh,wk,"nominated a safe partner");
        });
        break;}
      case "veto-ceremony":{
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
    if(!influenceOn(s))return 0;
    const st=s.story;let v=0;
    for(const t of st.threads){
      if(t.status==="closed"||t.aId!==aId||t.bId!==bId)continue;
      if(t.kind==="grudge")v-=t.weight*1.6;
      else if(t.kind==="bond")v+=t.weight*1.4;
      else if(t.kind==="debt")v+=t.weight*1.2;
    }
    for(const d of st.deals){
      if(d.status!=="active")continue;
      const wk=typeof s.week==="number"?s.week:99;if(wk<d.fromWeek)continue;
      if(!((d.aId===aId&&d.bId===bId)||(d.aId===bId&&d.bId===aId)))continue;
      v+=d.type==="target"?0:(d.type==="info"?1:4);
    }
    const sh=(s.alliances||[]).filter(al=>al.active!==false&&al.memberIds.includes(aId)&&al.memberIds.includes(bId));
    sh.forEach(al=>{const str=Number(al.strength)||3;v+=(str-3)*1.5;});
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
