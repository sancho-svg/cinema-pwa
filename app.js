"use strict";
const $=s=>document.querySelector(s),esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ls={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const MODES={
documentaires:{l:"Documentaires",b:"Documentaires gratuits, en français",ph:"Océan, Kafka, un sujet, une envie…",sf:"documentaire",cap:80,e:"Aucun documentaire trouvé. Essayez un autre sujet."},
film:{l:"Films entiers",b:"Films entiers, en français",ph:"Un titre, ou une envie : film calme, années 70…",sf:"film complet",cap:80,e:"Aucun film entier trouvé. Essayez un autre titre."},
serie:{l:"Séries",b:"Séries, en français",ph:"Une série, un personnage, une envie…",sf:"série épisode",cap:180,e:"Aucune série trouvée. Essayez un autre titre."},
sport:{l:"Sport en direct",b:"Sport en direct et rediffusions gratuites, en français",ph:"PSG, Roland-Garros, match en direct, Ligue 1…",sf:"match direct",cap:60,e:"Aucun direct ni rediffusion trouvé pour le moment."}};
const RX={tr:/bande[- ]annonce|trailer|teaser|extrait|making[- ]of|avant[- ]première|sneak peek|clip officiel|preview|\bspot\b|promo/i,
se:/série|saison|season|épisode|episode|feuilleton|intégrale|\bS\d{1,2}E\d{1,2}\b|\b\d{1,2}x\d{2}\b/i,
dc:/documentaire|documentary|reportage|\bdocu\b|investigation|grand reportage|enquête|envoyé spécial|zone interdite|thinkerview|magazine|complément d'enquête/i,
sp:/\bmatch\b|\blive\b|en direct|retransmission|championnat|ligue|coupe|tournoi|football|\bfoot\b|rugby|basket|tennis|formule 1|\bF1\b|cyclisme|handball|volley/i,
fi:/film complet|film entier|long métrage|téléfilm/i,fr:/\bvf\b|vostfr|sous-titr|version française|en français/i,
off:/cours|tutoriel|masterclass|webinaire|mooc|conférence|leçon/i};
function classify(c){const t=c.title+" "+(c.summary||"");
 if(RX.tr.test(c.title)||(c.minutes&&c.minutes<3&&!RX.sp.test(t)))return null;
 const h=[];if(RX.sp.test(t))h.push("sport");
 if(RX.off.test(t)&&!h.length)return null;
 if(RX.se.test(t))h.push("serie");if(RX.dc.test(t))h.push("documentaires");
 if(RX.fi.test(t)||(c.minutes>=75&&!h.length))h.push("film");
 return h.length===1?h[0]:null}
function keep(c,m,lang){if(classify(c)!==m)return false;
 if(m!=="sport"){if(!(c.lang||RX.fr.test(c.title+" "+(c.summary||""))))return false;if(lang&&c.lang!==lang)return false}return true}
const strip=s=>(s||"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,500);
const ALLOW=/^https:\/\/(www\.youtube-nocookie\.com\/embed\/|www\.dailymotion\.com\/embed\/video\/|archive\.org\/embed\/|odysee\.com\/\$\/embed\/|[^/]+\/videos\/embed\/|ok\.ru\/videoembed\/|vk\.com\/video_ext|player\.vimeo\.com\/video\/|www\.arte\.tv\/embed|player\.rts\.ch\/|www\.onf\.ca\/embed|upload\.wikimedia\.org\/)/;
const embedFor=u=>{let m;if(m=u.match(/youtube\.com\/watch\?v=([\w-]{11})/))return"https://www.youtube-nocookie.com/embed/"+m[1];
 if(m=u.match(/dailymotion\.com\/video\/(\w+)/))return"https://www.dailymotion.com/embed/video/"+m[1];
 if(m=u.match(/archive\.org\/details\/([^/?#]+)/))return"https://archive.org/embed/"+m[1]};
let S={q:"",mode:"documentaires",duree:"",tri:"",lang:"",theme:"",fs:100,...ls.get("cine-reglages",{})};
const K=ls.get("cine-cles",{}),save=()=>ls.set("cine-reglages",S);
let FAV=ls.get("cine-favoris",[]),pool=[],view=[],shown=18,run=0,showFav=false;
const key=t=>t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"");
async function jget(u,sig,h){const r=await fetch(u,{signal:sig,headers:h});if(!r.ok)throw 0;return r.json()}
const SRC=[
async(q,sg)=>{const d=await jget("https://api.dailymotion.com/videos?languages=fr&limit=40&fields=id,title,description,duration,thumbnail_240_url,url&search="+encodeURIComponent(q),sg);
 return d.list.map(v=>({title:v.title,summary:strip(v.description),minutes:Math.round(v.duration/60),thumb:v.thumbnail_240_url,url:v.url,site:"dailymotion.com",lang:"vf",embed:"https://www.dailymotion.com/embed/video/"+v.id}))},
async(q,sg)=>{const d=await jget("https://archive.org/advancedsearch.php?output=json&rows=40&fl[]=identifier&fl[]=title&fl[]=description&fl[]=runtime&q="+encodeURIComponent("("+q+") AND mediatype:movies AND language:(fre OR fra OR french)"),sg);
 return d.response.docs.map(v=>{const m=String(v.runtime||"").match(/(?:(\d+):)?(\d+):(\d+)$/);return{title:v.title,summary:strip([].concat(v.description||"")[0]),minutes:m?(+(m[1]||0))*60+ +m[2]:undefined,thumb:"https://archive.org/services/img/"+v.identifier,url:"https://archive.org/details/"+v.identifier,site:"archive.org",lang:"vf",embed:"https://archive.org/embed/"+v.identifier}})},
async(q,sg)=>{const d=await jget("https://sepiasearch.org/api/v1/search/videos?count=40&languageOneOf=fr&search="+encodeURIComponent(q),sg);
 return d.data.map(v=>({title:v.name,summary:strip(v.description),minutes:Math.round(v.duration/60),thumb:v.thumbnailUrl,url:v.url,site:new URL(v.url).hostname,lang:"vf",embed:v.embedUrl}))},
async(q,sg)=>{const d=await jget("https://lighthouse.lbry.com/search?size=30&mediaType=video&s="+encodeURIComponent(q),sg);
 return d.filter(v=>v.name&&v.claimId).map(v=>({title:v.title||v.name,summary:"",url:"https://odysee.com/"+v.name+":"+v.claimId.slice(0,1),site:"odysee.com",lang:"",embed:"https://odysee.com/$/embed/"+v.name+"/"+v.claimId}))},
async(q,sg)=>{const d=await jget("https://commons.wikimedia.org/w/api.php?origin=*&action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=30&prop=imageinfo&iiprop=url&gsrsearch="+encodeURIComponent("filetype:video "+q),sg);
 return Object.values(d.query?.pages||{}).map(p=>({title:(p.title||"").replace(/^(Fichier|File):/,"").replace(/\.\w+$/,""),summary:"",url:"https://commons.wikimedia.org/wiki/"+encodeURIComponent(p.title),site:"commons.wikimedia.org",lang:"",video:p.imageinfo?.[0]?.url}))},
async(q,sg)=>{if(!K.y)return[];const b="https://www.googleapis.com/youtube/v3/";
 const s=await jget(b+"search?part=snippet&type=video&maxResults=25&relevanceLanguage=fr&key="+K.y+"&q="+encodeURIComponent(q),sg);
 const ids=s.items.map(i=>i.id.videoId).join(",");if(!ids)return[];const v=await jget(b+"videos?part=contentDetails&key="+K.y+"&id="+ids,sg),du={};
 v.items.forEach(i=>{const m=i.contentDetails.duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);du[i.id]=(+(m[1]||0))*60+ +(m[2]||0)});
 return s.items.map(i=>({title:i.snippet.title,summary:strip(i.snippet.description),minutes:du[i.id.videoId],thumb:i.snippet.thumbnails?.medium?.url,url:"https://www.youtube.com/watch?v="+i.id.videoId,site:"youtube.com",lang:"vf",embed:"https://www.youtube-nocookie.com/embed/"+i.id.videoId}))},
// Web ouvert : tout site public renvoyé par le moteur Google configuré sur « tout le web »
async(q,sg)=>{if(!K.g||!K.x)return[];
 const all=await Promise.all([q,q+" regarder gratuit"].map(v=>jget("https://www.googleapis.com/customsearch/v1?num=10&lr=lang_fr&key="+K.g+"&cx="+K.x+"&q="+encodeURIComponent(v),sg).catch(()=>({items:[]}))));
 return all.flatMap(d=>d.items||[]).map(r=>({title:strip(r.title),summary:strip(r.snippet),url:r.link,site:new URL(r.link).hostname.replace(/^www\./,""),thumb:r.pagemap?.cse_thumbnail?.[0]?.src,lang:"vf",embed:embedFor(r.link)}))}];
function dOK(c){const d=S.duree;if(!d)return true;if(c.minutes==null)return false;return d==="s"?c.minutes<60:d==="m"?c.minutes>=60&&c.minutes<=90:c.minutes>90}
function paint(done){const m=MODES[S.mode],seen=new Set(),nq=key(S.q);
 let a=pool.filter(c=>keep(c,S.mode,S.lang)&&dOK(c)&&!seen.has(key(c.title))&&seen.add(key(c.title)));
 const sc=c=>{const t=key(c.title);return(t===nq?4:t.startsWith(nq)?2:t.includes(nq)?1:0)+(c.lang==="vf"?1:0)+(S.mode==="sport"&&/live|direct/i.test(c.title)?2:0)};
 a=S.tri==="d"?a.sort((x,y)=>(y.minutes||0)-(x.minutes||0)):a.sort((x,y)=>sc(y)-sc(x));
 view=a.slice(0,m.cap);if(view.length&&done)ls.set("cine-cache:"+S.mode+":"+key(S.q),view.slice(0,40));
 $("st").textContent=!view.length?(done?m.e:"Recherche en cours…"):done?view.length+" résultat"+(view.length>1?"s":"")+".":"Premiers résultats. La recherche continue.";
 draw()}
function draw(){const g=$("grid");g.innerHTML=view.slice(0,shown).map((c,i)=>card(c,i)).join("");$("more").hidden=view.length<=shown}
const isFav=c=>FAV.some(f=>f.url===c.url);
function card(c,i){const dur=c.live?"LIVE":c.minutes?c.minutes+" min":"";
 return`<div class="c" data-i="${i}" tabindex="0" role="button">${c.thumb?`<img loading="lazy" referrerpolicy="no-referrer" src="${esc(c.thumb)}" alt="">`:'<div class="ph"></div>'}<div><b>${esc(c.title)}</b><small>${[dur,c.year,esc(c.site)].filter(Boolean).join(" · ")}</small> <span class="badge">${c.lang==="vostfr"?"VOSTFR":c.lang?"VF":"fr?"}</span></div><button class="h${isFav(c)?" on":""}" data-h="${i}" aria-label="Favori">♥</button></div>`}
async function search(){const q=S.q.trim();save();showFav=false;shown=18;const t=++run;
 if(q.length<2){pool=[];view=[];$("st").textContent="Tapez au moins 2 caractères.";draw();links();return}
 pool=ls.get("cine-cache:"+S.mode+":"+key(q),[]);paint(false);links();
 const ac=new AbortController(),to=setTimeout(()=>ac.abort(),45000),full=q+" "+MODES[S.mode].sf;
 await Promise.allSettled(SRC.map(async f=>{try{const r=await f(full,ac.signal);if(t!==run)return;pool=pool.concat(r.filter(c=>c.title&&c.url));paint(false)}catch{}}));
 clearTimeout(to);if(t===run)paint(true)}
function links(){const q=S.q.trim(),e=encodeURIComponent,f=e((q?q+" ":"")+MODES[S.mode].sf);
 const L=[["Google","https://www.google.com/search?q="+f],["YouTube","https://www.youtube.com/results?search_query="+f],["DuckDuckGo","https://duckduckgo.com/?q="+f],["Bing","https://www.bing.com/search?q="+f],["Internet Archive","https://archive.org/search?query="+e(q)],["JustWatch","https://www.justwatch.com/fr/recherche?q="+e(q)],["France.tv","https://www.france.tv/recherche/?q="+e(q)],["ARTE","https://www.arte.tv/fr/search/?q="+e(q)],["WikiFlix","https://wikiflix.toolforge.org/"],["HENRI","https://www.henri.film/"]];
 $("links").innerHTML=L.map(l=>`<a href="${l[1]}" target="_blank" rel="noopener noreferrer">${l[0]}</a>`).join("")}
function open(c){const d=$("dlg"),pl=c.embed&&ALLOW.test(c.embed)?`<iframe src="${esc(c.embed)}" allow="fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`:c.video&&ALLOW.test(c.video)?`<video controls src="${esc(c.video)}"></video>`:`<p>Pas de lecteur intégré. Ce programme se lit sur ${esc(c.site)}.</p>`;
 d.innerHTML=`<h2>${esc(c.title)}</h2>${pl}<p><small>${[c.minutes?c.minutes+" min":"",esc(c.site),c.lang==="vostfr"?"VOSTFR":"VF"].filter(Boolean).join(" · ")}</small></p><p>${esc(c.summary)||"<i>Pas de synopsis disponible.</i>"}</p>
 <div class="row"><a class="btn" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">Ouvrir sur ${esc(c.site)}</a><button class="btn" id="dk">${isFav(c)?"Retirer":"Garder"}</button><button class="btn" id="dm">Dans le même esprit</button>${S.mode==="serie"?`<a class="btn" href="https://www.justwatch.com/fr/recherche?q=${encodeURIComponent(c.title)}" target="_blank" rel="noopener noreferrer">JustWatch</a>`:""}<button class="btn" id="dc">Fermer</button></div>`;
 d.showModal();$("#dc").onclick=()=>d.close();d.onclose=()=>{d.innerHTML=""};
 $("#dk").onclick=()=>{tog(c);d.close()};$("#dm").onclick=()=>{d.close();S.q=c.title.split(/[-–:(|]/)[0].trim().split(" ").slice(0,3).join(" ");$("q").value=S.q;search()}}
function tog(c){FAV=isFav(c)?FAV.filter(f=>f.url!==c.url):[c,...FAV].slice(0,40);ls.set("cine-favoris",FAV);draw()}
function ui(){const r=document.documentElement;S.theme?r.dataset.theme=S.theme:delete r.dataset.theme;r.style.setProperty("--fs",S.fs+"%");
 document.querySelectorAll("#tabs button").forEach(b=>b.setAttribute("aria-selected",b.dataset.m===S.mode));
 $("banner").textContent=MODES[S.mode].b;$("q").placeholder=MODES[S.mode].ph;$("lang").hidden=$("ll").hidden=S.mode==="sport"}
$("tabs").innerHTML=Object.keys(MODES).map(k=>`<button role="tab" data-m="${k}">${MODES[k].l}</button>`).join("");
$("tabs").onclick=e=>{const b=e.target.closest("button");if(!b)return;S.mode=b.dataset.m;S.duree="";$("dur").value="";ui();search()};
$("grid").onclick=e=>{const h=e.target.closest("[data-h]");if(h){e.stopPropagation();return tog(view[+h.dataset.h])}const c=e.target.closest(".c");if(c)open(view[+c.dataset.i])};
$("grid").onkeydown=e=>{if(e.key==="Enter"&&e.target.classList.contains("c"))open(view[+e.target.dataset.i])};
let tm;$("q").oninput=e=>{clearTimeout(tm);tm=setTimeout(()=>{S.q=e.target.value;search()},120)};
$("q").onkeydown=e=>{if(e.key==="Enter"){clearTimeout(tm);S.q=e.target.value;search()}};
$("go").onclick=()=>{S.q=$("q").value;search();$("st").scrollIntoView({behavior:"smooth"})};
$("x").onclick=()=>{$("q").value=S.q="";search();$("q").focus()};
$("dur").onchange=e=>{S.duree=e.target.value;save();paint(true)};$("lang").onchange=e=>{S.lang=e.target.value;save();paint(true)};$("tri").onchange=e=>{S.tri=e.target.value;save();paint(true)};
$("more").onclick=()=>{shown+=18;draw()};
$("fv").onclick=()=>{showFav=true;view=FAV;shown=18;$("st").textContent=FAV.length?"Vos favoris (gardés sur cet appareil).":"Aucun favori pour l’instant.";draw()};
document.addEventListener("keydown",e=>{if(e.key==="/"&&!/INPUT|SELECT/.test(document.activeElement.tagName)){e.preventDefault();$("q").focus()}});
$("fsm").onclick=()=>{S.fs=Math.max(85,S.fs-10);ui();save()};$("fsp").onclick=()=>{S.fs=Math.min(150,S.fs+10);ui();save()};
$("th").onclick=()=>{const d=document.documentElement.dataset.theme==="dark"||(!S.theme&&matchMedia("(prefers-color-scheme:dark)").matches);S.theme=d?"light":"dark";ui();save()};
$("cfg").onclick=()=>{$("kg").value=K.g||"";$("kx").value=K.x||"";$("ky").value=K.y||"";$("set").showModal()};
$("kc").onclick=()=>$("set").close();
$("ks").onclick=()=>{K.g=$("kg").value.trim();K.x=$("kx").value.trim();K.y=$("ky").value.trim();ls.set("cine-cles",K);$("set").close();search()};
const P=new URLSearchParams(location.search);
if(MODES[P.get("mode")])S.mode=P.get("mode");if(P.get("q"))S.q=P.get("q");if(P.get("duree"))S.duree=P.get("duree");if(P.get("tri"))S.tri=P.get("tri");
$("q").value=S.q;$("dur").value=S.duree;$("tri").value=S.tri;$("lang").value=S.lang;ui();links();
if(P.get("fav"))$("fv").click();else if(S.q)search();
if("serviceWorker"in navigator)addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
