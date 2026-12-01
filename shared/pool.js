// Challenge pool and board generator. Shared by the server and the browser.
/* [tier 1 easy | 2 medium | 3 hard, category, text] tuned for ~#35k-40k players */
const POOL=[
[1,"sr","Pass any {s+0}★+ map"],[1,"sr","Pass three different {s+0}★+ maps"],[1,"fc","FC any {s-0.5}★+ map"],[1,"rank","Get an S on a {s-0.5}★+ map"],
[1,"acc","Get 95%+ accuracy on a {s+0}★+ map"],[1,"rank","Get an A or better on a {s+1}★+ map"],[1,"miss","Pass a {s+0.5}★+ map with fewer than 5 misses"],
[1,"combo","Get a {c110}+ combo"],[1,"len","Pass a {s-0.3}★+ map longer than 4 minutes"],[1,"len","Pass a {s+0.3}★+ map shorter than 60 seconds"],
[1,"bpm","Pass a {s+0}★+ map at 200+ BPM"],[1,"bpm","Pass a map under 120 BPM at {s-0.5}★+"],[1,"mods","Pass a {s+0}★+ map with HD"],
[1,"mods","Pass a {s+0}★+ map with HR"],[1,"mods","Pass a map with EZ ({s-1}★+ nomod SR)"],[1,"mods","Pass a {s-1}★+ map with HT (modded SR)"],
[1,"artist","Pass any Camellia map, {s-0.5}★+"],[1,"artist","Pass a {s-0.3}★+ map by xi"],[1,"artist","Pass a {s-0.3}★+ nanahira map"],[1,"artist","Pass a {s+0}★+ map by a Featured Artist"],
[1,"artist","Pass a {s-0.3}★+ Touhou arrangement"],[1,"artist","Pass a {s-0.3}★+ map from a video game soundtrack"],[1,"artist","Pass a {s+0}★+ anime opening or ending"],
[1,"mapper","Pass a {s+0}★+ map by Sotarks"],[1,"mapper","Pass a {s+0}★+ map by a mapper whose name starts with your first letter"],
[1,"status","Pass a {s-0.3}★+ Loved map"],[1,"status","Pass a {s-0.3}★+ map ranked in 2026"],[1,"status","Pass a map ranked in 2010 or earlier with DT"],[1,"status","Pass a {s-0.5}★+ map ranked the year you were born"],
[1,"title","Pass a {s-0.3}★+ map with \"Remix\" or \"Mix\" in the title"],[1,"title","Pass a {s-0.5}★+ map with a number in the title"],[1,"title","Pass a {s-0.5}★+ map with a colour in the title"],
[1,"title","Pass a {s-0.5}★+ map with an animal in the title"],[1,"title","Pass a {s-0.5}★+ map whose title starts with Q, X or Z"],[1,"title","Pass a {s-0.5}★+ map with a one-word title"],
[1,"lang","Pass a {s-0.5}★+ song not in English or Japanese"],[1,"lang","Pass a song with Norwegian, Swedish or Danish lyrics"],[1,"lang","Pass an instrumental song at {s+0}★+"],
[1,"objects","Pass a {s-0.5}★+ map with 1,000+ objects"],[1,"misc","Pass three {s+0}★+ maps in a row without failing"],
[1,"misc","Pass a map your opponent picks ({s-0.5}★+)"],[1,"misc","Get a C rank on a {s-1}★+ map"],[1,"misc","Get a D rank on a {s-2}★+ map"],
[1,"pp","Set a play worth {p0.5}pp+"],[1,"misc","Pass 5 maps in a row from the newest ranked list, each {s-0.5}★+"],[1,"misc","Pass a {s-0.3}★+ map with a spinner over 5 seconds long"],
[1,"mp","Play a full match in a 4+ player multiplayer lobby"],[1,"cs","Pass a {s-0.5}★+ map with CS 5+ (nomod)"],[1,"ar","Pass a {s+0}★+ map with AR 8 or lower"],
[2,"fc","FC any {s+0.5}★+ map"],[2,"fc","FC a map longer than 3 minutes at {s+0}★+"],[2,"fc","FC a {s+0}★+ map with HD"],[2,"fc","FC a {s-0.5}★+ map with EZ (nomod SR)"],
[2,"acc","Get 98%+ accuracy on a {s+0}★+ map"],[2,"acc","Get 96%+ accuracy on a {s+0.5}★+ map"],[2,"acc","Finish a {s-1}★+ map with accuracy between 69.00% and 69.99%"],
[2,"rank","Get an S on a {s+0.5}★+ map"],[2,"rank","Get S ranks on three {s+0}★+ maps in a row"],[2,"sr","Pass a {s+1}★+ map"],[2,"sr","Pass two different {s+1}★+ maps"],
[2,"mods","Pass a {s+0.5}★+ map with DT"],[2,"mods","Pass a {s+0.5}★+ map with HDHR"],[2,"mods","Pass a map with FL ({s-1}★+ nomod SR)"],[2,"mods","Pass a {s+0}★+ map with HDDT"],
[2,"mods","Pass a {s+2}★+ map (nomod SR) with HT"],[2,"mods","Get an A with HR on a {s+0.5}★+ map"],[2,"combo","Get a {c190}+ combo"],
[2,"len","Pass a {s+0}★+ map longer than 5 minutes"],[2,"len","Pass a marathon (7+ minutes) at {s-0.5}★+"],[2,"bpm","Pass a map at 250+ BPM (with or without DT)"],
[2,"bpm","Pass a {s+0}★+ map at exactly 180 BPM"],[2,"artist","Pass a {s+1}★+ Camellia map"],[2,"artist","Pass a DragonForce map at {s+0}★+"],[2,"artist","Pass a {s+0}★+ map by Kurokotei"],
[2,"artist","Pass a {s+0.3}★+ map by t+pazolite"],[2,"artist","Pass a metal song at {s+0.5}★+"],[2,"artist","Pass a DnB or hardstyle track at {s+0.5}★+"],
[2,"mapper","Pass a {s+0}★+ map by Monstrata"],[2,"status","Pass a pre-2012 ranked map with DT"],[2,"status","Pass a Loved map at {s+1}★+"],
[2,"ar","Pass a {s+0}★+ map with AR 7 or lower"],[2,"od","Pass a map with OD 9.5+ (nomod) at {s+0}★+"],[2,"cs","Pass a {s-0.8}★+ map with CS 6+ (nomod)"],
[2,"miss","Pass a {s+0}★+ map with exactly 1 miss"],[2,"miss","Finish a {s-1}★+ map with 50+ misses without failing"],[2,"pp","Set a play worth {p0.7}pp+"],
[2,"pp","Set a new top 100 play"],[2,"mp","Win a multiplayer match against 4+ players"],[2,"misc","Pass a map your opponent picks ({s+0.5}★+)"],
[2,"misc","Pass a {s+0}★+ map with the cursor size set to the smallest (honour system)"],[2,"misc","Pass a {s-0.5}★+ map using one key only (honour system)"],
[2,"misc","Pass five {s+0.5}★+ maps in a row without failing"],[2,"objects","Pass a {s-0.5}★+ map with 2,000+ objects"],[2,"misc","Get 100+ combo on a {s+1.5}★+ map"],
[2,"misc","Pass a {s+0}★+ map with Sudden Death"],[2,"misc","Pass a {s+0}★+ stream map (150+ BPM streams of 16+ notes)"],
[3,"fc","FC any {s+1}★+ map"],[3,"fc","FC a {s+0}★+ map with HDHR"],[3,"fc","FC a {s+0.5}★+ map with DT"],[3,"fc","FC a {s+0}★+ map longer than 4 minutes"],
[3,"fc","FC a {s+0}★+ map with EZ (nomod SR)"],[3,"fc","FC a {s+0.5}★+ Camellia map"],[3,"acc","Get 99%+ accuracy on a {s+0}★+ map"],[3,"acc","Get 97%+ accuracy on a {s+1}★+ map"],
[3,"rank","SS any {s-0.5}★+ map"],[3,"rank","SS a map longer than 3 minutes ({s-1}★+)"],[3,"rank","Get an S with HDDT on a {s+0.5}★+ map"],
[3,"sr","Pass a {s+1.5}★+ map"],[3,"sr","Pass a {s+2}★+ map"],[3,"mods","Pass a {s+1}★+ map with DT"],[3,"mods","Pass a map with FL ({s+0}★+ nomod SR)"],
[3,"mods","Pass a {s+0.5}★+ map with HDDTHR"],[3,"mods","Pass a {s+1}★+ map with HDHR"],[3,"combo","Get a {c320}+ combo"],[3,"len","Pass a 10+ minute map at {s+0}★+"],
[3,"bpm","Pass a map at 300+ BPM (with or without DT)"],[3,"pp","Set a new top 10 play"],[3,"pp","Set a play worth {p0.9}pp+"],
[3,"lb","Get #1 on a map's Norwegian leaderboard"],[3,"lb","Get a top {l700} global score on a ranked map"],[3,"miss","Pass a {s+1.5}★+ map with under 10 misses"],
[3,"artist","Pass any difficulty of Freedom Dive rated {s+1}★+"],[3,"artist","Pass a {s+2}★+ Camellia map"],[3,"misc","Pass a map your opponent picks ({s+1.5}★+)"],
[3,"misc","Pass a {s+0.5}★+ map with Perfect"],[3,"objects","Pass a map with 3,000+ objects at {s+0}★+"],[3,"misc","Get 500+ combo on a {s+1.5}★+ map"],
[3,"misc","FC three {s+0}★+ maps in a row"],
/* medals */
[2,"medal","Unlock any medal you don't have yet"],[3,"medal","Unlock two new medals"],[3,"medal","Unlock a hush-hush medal"],
/* sniping each other */
[1,"snipe","Beat your opponent's score on a map from their recent plays"],[1,"snipe","Get #1 on your friends leaderboard for any {s+0}★+ map"],
[2,"snipe","Snipe one of your opponent's top 100 plays"],[2,"snipe","Beat your opponent's score on a map they pick for you"],
[3,"snipe","Snipe one of your opponent's top 10 plays"],[3,"snipe","Snipe your opponent's #1 top play"],
[2,"snipe","Improve the score on one of your own top 100 plays"],[3,"snipe","Improve your own #1 top play"],
/* multiplayer */
[1,"mp","Beat your opponent head-to-head in a multi lobby (one map)"],[2,"mp","Win a random public multi lobby (first one you join)"],
[2,"mp","Win 2 maps in a row in a public multi lobby"],[3,"mp","Get first place in a multi lobby with 8+ players"],[3,"mp","Win 3 maps in a row in a public multi lobby"],
/* rank and pp */
[2,"climb","Gain {g0.03}pp+ total during the game"],[2,"climb","Climb {r0.004}+ global ranks during the game"],[3,"climb","Climb {r0.015}+ global ranks during the game"],
[1,"pp","Set any new top 200 play"],
/* leaderboards */
[2,"lb","Get a top {l35} global score on a ranked {s+0}★+ map"],[2,"lb","Get a top 10 on a map's Norwegian leaderboard"],
/* random and map picks */
[1,"rand","Press random (F2) three times and pass the third map"],[1,"rand","Pass the hardest difficulty of the newest ranked map"],
[1,"rand","Pass a {s-0.3}★+ map with under 10,000 plays"],[1,"rand","Pass a map with 10 million+ plays and get an A or better"],[1,"rand","Pass a {s-0.3}★+ Qualified map"],
[1,"rand","Pass a {s+0}★+ Graveyard map"],[1,"rand","Play a map from your opponent's most played list and get an A or better"],
[2,"rand","Pass the map your opponent's #1 top play is on (any score)"],
/* lazer and other modes */
[1,"lazer","Complete today's Daily Challenge on lazer"],[2,"lazer","Beat your opponent's score in today's Daily Challenge"],
[1,"mode","Pass a 3★+ osu!taiko map"],[1,"mode","Pass a 3★+ osu!catch map"],[2,"mode","Pass a 3★+ osu!mania 4K map"],
[2,"misc","Pass a {s-0.5}★+ map with your non-main input: mouse if you use tablet, or the other way round (honour system)"]
];
const PRESETS={chill:[12,10,3],balanced:[8,11,6],sweaty:[3,11,11]};
function rng(seed){let h=1779033703^seed.length;for(let i=0;i<seed.length;i++){h=Math.imul(h^seed.charCodeAt(i),3432918353);h=h<<13|h>>>19}let a=h>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function shuffle(a,r){for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
const RT=[[1,9.6],[100,8.8],[1000,8],[5000,7.2],[10000,6.8],[20000,6.3],[40000,5.6],[80000,5],[150000,4.4],[300000,3.7],[600000,3],[1500000,2.2],[5e6,1.6]];
const PT=[[1,1300],[100,900],[1000,650],[5000,520],[10000,460],[20000,400],[40000,340],[80000,280],[150000,220],[300000,160],[600000,110],[1500000,60],[5e6,30]];
function interp(T,r){r=Math.min(5e6,Math.max(1,r||40000));const L=Math.log10(r);for(let i=1;i<T.length;i++)if(r<=T[i][0]){const a=Math.log10(T[i-1][0]),b=Math.log10(T[i][0]);return T[i-1][1]+(T[i][1]-T[i-1][1])*(L-a)/(b-a)}return T[T.length-1][1]}
function ctxFor(rank,adj){adj=+adj||0;return{rank:rank||40000,B:interp(RT,rank)+adj,top:interp(PT,rank)*(1+adj*.15)}}
const nice=n=>{const m=n<50?5:n<200?10:n<1000?50:n<5000?100:500;return Math.max(m,Math.round(n/m)*m)};
function fill(t,c){return t.replace(/\{([sprclg])([+-]?[\d.]+)\}/g,(m,k,v)=>{v=+v;
  if(k==="s"){const o=v>1?1+(v-1)*.7:v;return String(Math.round(Math.max(1,c.B+o)*10)/10)}
  if(k==="p")return String(nice(c.top*v));if(k==="c")return nice(c.B*v).toLocaleString("en-US");
  if(k==="r")return nice(c.rank*v).toLocaleString("en-US");if(k==="l")return nice(c.rank/v).toLocaleString("en-US");
  return String(Math.max(3,Math.round(c.top*v)))})}
function generate(seed,preset,ctx){ctx=ctx||ctxFor(40000,0);const r=rng(seed),counts=PRESETS[preset]||PRESETS.balanced,cat={},out=[];
  [1,2,3].forEach((tier,k)=>{const opts=shuffle(POOL.map((p,i)=>i).filter(i=>POOL[i][0]===tier),r);let n=counts[k];
    for(const pass of [3,99])for(const i of opts){if(!n)break;if(out.includes(i))continue;const c=POOL[i][1];if((cat[c]||0)>=pass)continue;cat[c]=(cat[c]||0)+1;out.push(i);n--}});
  return shuffle(out,r).map(i=>({t:fill(POOL[i][2],ctx),tier:POOL[i][0],c:POOL[i][1]}))}
function randomSeed(){const w=["circle","slider","spinner","stream","jump","combo","approach","cursor","tablet","sotarks","farm","choke"];return w[Math.random()*w.length|0]+"-"+(Math.random()*9000+1000|0)}

export {POOL,PRESETS,rng,shuffle,generate,ctxFor,fill,randomSeed};
