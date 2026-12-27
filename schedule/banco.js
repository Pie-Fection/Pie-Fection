// ══════════════════════════════════════════════
//  BANCO DE CONHECIMENTO + PONTOS (conhecimento, review e vendas)
//  EM TESTE: só o Douglas, entrando como Admin, vê esta tela (kbAllowed).
//  Tudo fica em pie-fection/kb: {e:{id:lançamento}, cfg}; as fotos ficam em feed_img/kb_*.
//  Nada aqui manda push, email ou post para a equipe.
//  ANTES DE ABRIR PARA A EQUIPE: qualquer membro logado consegue ler e gravar pie-fection/kb
//  pelas regras atuais do banco. Mudar para coleções próprias, com regras que só deixem o
//  autor e o admin lerem um envio pendente e só o admin aprovar e dar pontos.
// ══════════════════════════════════════════════
const KB_OWNER = 'douglas';
const KB_CFG = {know:1, review:1, sales:[{n:'Crema di Padano', p:1},{n:'Risoto', p:1},{n:"Chef's Suggestion", p:1},{n:'Entrada', p:0.5}], prizes:[{n:'Sobremesa pequena', p:20}], alias:{}};
const KB_QUESTIONS = [
  ['Montagem de pizza','O que não dá para fazer em uma pizza pequena?'],
  ['Rotina da casa','Qual é a ordem para fechar a sua estação?'],
  ['Situações reais','Que dúvida de cliente você ouviu esta semana, e qual é a resposta certa?'],
  ['Montagem de pizza','Quais bordas existem em cada tamanho?'],
  ['Recheios','Quais pizzas já levam Catupiry?'],
  ['Rotina da casa','O que conferir antes de um pedido sair?'],
  ['Preço','Como se cobra uma pizza meio a meio?'],
  ['Restrições','O que responder a quem pede sem glúten?'],
  ['Recheios','O que muda entre Calabresa e Sicilian?'],
  ['Retirada e entrega','A que horas começa a entrega, e qual é o pedido mínimo?'],
  ['Outros pratos','Quais proteínas podem ser trocadas no risoto?'],
  ['Restrições','O que responder a quem pede sem carne ou sem queijo?'],
  ['Rotina da casa','Qual é a ordem para abrir a sua estação?'],
  ['Outros pratos','Quais molhos existem para as wings?'],
  ['Preço','Quanto custa um recheio extra em cada tamanho?']
];

let kbE = {}, kbCfg = {...KB_CFG}, kbLoaded = false, kbUnsub = null, kbError = '';
let kbAs = '';            // '' = manager; ou o id de quem o manager está simulando
let kbTab = 'wait', kbArea = '*', kbQuery = '', kbDirty = false, kbPeriod = 'month';
let kbForm = {};          // o que está aberto na janela de envio

function kbAllowed(){ return !!(isAdmin() && currentUser.id === KB_OWNER); }
const kbEl = id => document.getElementById(id);
const kbEsc = t => escHtml(String(t ?? '')).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const kbNum = v => { const n = parseFloat(String(v).replace(',','.')); return isFinite(n) && n >= 0 ? Math.round(n*100)/100 : NaN; };
const kbPts = n => `${String(n).replace('.',',')} ponto${Math.abs(n)===1?'':'s'}`;
const kbWhen = ts => new Date(ts).toLocaleString('en-US',{month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'}).replace(',',' às').replace(/ (AM|PM)$/,(m)=>m.toLowerCase());
const kbList = k => Object.entries(kbE).map(([id,x])=>({id,...x})).filter(x=>!k || x.k===k);
const kbStaff = () => usersAZ().filter(([,u])=>u.role==='emp' && u.active!==false && !u.isVisitor);
const kbName = uid => uid ? (nameOf(uid) || 'Alguém') : 'Pie·Fection';
const kbBalance = uid => Math.round(kbList().filter(x=>x.uid===uid && (x.st==='approved' || (x.k==='redeem' && x.st==='pending'))).reduce((s,x)=>s+(x.pts||0),0)*100)/100;

// ── Dados ──
function kbDoc(){ return db.collection('pie-fection').doc('kb'); }
function kbStart(){
  if(kbUnsub || !kbAllowed() || !firebaseAvailable()) return;
  kbUnsub = kbDoc().onSnapshot(d=>{
    const x = d.exists ? d.data() : {};
    kbE = x.e || {}; kbCfg = {...KB_CFG, ...(x.cfg||{})}; kbLoaded = true; kbError = '';
    kbBadge(); kbRefresh();
  }, e=>{ console.warn('kb:', e); kbError = 'Não consegui abrir o banco. Recarregue a página.'; kbUnsub = null; kbRefresh(); });
}
function kbStop(){
  if(kbUnsub) kbUnsub();
  kbUnsub = null; kbE = {}; kbCfg = {...KB_CFG}; kbLoaded = false; kbAs = ''; kbTab = 'wait'; kbArea = '*'; kbQuery = '';
  closeModal('modal-kb'); kbEl('kb-body').innerHTML = ''; kbEl('kb-mural').innerHTML = '';
}
const kbNewId = () => 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2,7);
async function kbSave(patch, ok){
  try{ await kbDoc().set(patch, {merge:true}); if(ok) showToast(ok); return true; }
  catch(e){ console.warn('kb save:', e); showToast('Não foi possível salvar'); return false; }
}
const kbPut = (id, x, ok) => kbSave({e:{[id]:x}}, ok);
function kbTyping(){ const a = document.activeElement; return !!(a && a.closest && a.closest('#pg-kb') && /INPUT|SELECT|TEXTAREA/.test(a.tagName)); }
function kbRefresh(){
  if(!kbEl('pg-kb').classList.contains('active')) return;
  if(kbTyping()) kbDirty = true; else kbRender();
}
function kbBadge(){
  const n = kbList().filter(x=>x.st==='pending').length, b = kbEl('kb-badge');
  if(b){ b.textContent = n; b.style.display = n ? 'inline' : 'none'; }
}

// ── Repetidos: compara as palavras que importam, sem acento nem plural ──
const KB_STOP = new Set('a o as os um uma uns umas de do da dos das em no na nos nas e ou que se por para pra com sem ao aos the an of in on to and or is are it com nao sim ser ter tem pode podem faz fazer da dar vai ir so ja mais muito como quando qual quais isso este esta esse essa ele ela eles elas seu sua'.split(' '));
const kbNorm = t => String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const kbWords = t => new Set(kbNorm(t).split(' ').filter(w=>w && !KB_STOP.has(w)).map(w=>w.length>3 ? w.replace(/s$/,'') : w));
function kbSimilar(a, b){
  const x = kbWords(a), y = kbWords(b);
  if(x.size<2 || y.size<2) return 0;
  let n = 0; x.forEach(w=>{ if(y.has(w)) n++; });
  return n<2 ? 0 : 0.5*n/Math.min(x.size,y.size) + 0.5*n/(x.size+y.size-n);
}
const kbText = x => x.k==='know' ? x.title+' '+x.text : x.text;
// Quem mandou primeiro: o parecido mais antigo que ainda vale.
function kbFirst(x){
  return kbList(x.k).filter(y=>y.id!==x.id && y.ts<x.ts && ['pending','adjust','approved'].includes(y.st)
      && (x.k==='know' || y.uid===x.uid) && kbSimilar(kbText(x), kbText(y))>=(x.k==='know'?0.6:0.75))
    .sort((a,b)=>a.ts-b.ts)[0];
}

// ── Review: acha os nomes da equipe no texto lido ──
function kbLev1(a, b){  // no máximo uma letra de diferença
  if(Math.abs(a.length-b.length)>1) return false;
  let i = 0; while(i<a.length && a[i]===b[i]) i++;
  return a.slice(i+1)===b.slice(i+1) || a.slice(i)===b.slice(i+1) || a.slice(i+1)===b.slice(i);
}
function kbFindNames(text){
  const own = String(text||'').split(/response from the owner|\(owner\)|resposta do propriet[aá]rio/i)[0];
  const norm = ' '+kbNorm(own)+' ', words = norm.trim().split(' '), exact = [], close = [];
  kbStaff().forEach(([uid,u])=>{
    const names = [kbNorm(u.name).split(' ')[0], ...String(kbCfg.alias?.[uid]||'').split(',').map(kbNorm)].filter(n=>n.length>2);
    if(names.some(n=>norm.includes(' '+n+' '))) exact.push(uid);
    else if(names.some(n=>n.length>4 && words.some(w=>w.length>3 && kbLev1(n,w)))) close.push(uid);
  });
  // um nome exato ganha do parecido (Felipe não vira Filipe)
  const real = close.filter(uid=>!exact.some(e=>kbLev1(kbNorm(nameOf(uid)).split(' ')[0], kbNorm(nameOf(e)).split(' ')[0])));
  return {exact, close:real};
}
function kbLoadOcr(){
  if(window.Tesseract) return Promise.resolve();
  return new Promise((res, rej)=>{
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    s.integrity = 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F'; s.crossOrigin = 'anonymous';
    s.onload = res; s.onerror = ()=>{ s.remove(); rej(new Error('ocr')); };
    document.head.appendChild(s);
  });
}
function kbImage(file){
  return new Promise((res, rej)=>{
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = ()=>{ URL.revokeObjectURL(url); res(img); };
    img.onerror = ()=>{ URL.revokeObjectURL(url); rej(new Error('imagem')); };
    img.src = url;
  });
}
function kbCanvas(img, sc){
  const c = document.createElement('canvas');
  c.width = Math.max(1,Math.round(img.width*sc)); c.height = Math.max(1,Math.round(img.height*sc));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0,0,c.width,c.height); g.drawImage(img,0,0,c.width,c.height);
  return c;
}
function kbShrink(img){
  let max = 1100, q = 0.75, data = '';
  for(let i=0;i<6;i++){
    data = kbCanvas(img, Math.min(1, max/Math.max(img.width,img.height))).toDataURL('image/jpeg', q);
    if(data.length < 380000) break;
    max = Math.round(max*0.8); q = Math.max(0.45, q-0.08);
  }
  return data;
}
async function kbReadReview(img, onStep){
  await kbLoadOcr();
  const c = kbCanvas(img, Math.min(2.5, Math.max(1, 1400/img.width), 4000/img.height)), g = c.getContext('2d');
  // print em modo escuro: inverte para texto preto em fundo branco
  const px = g.getImageData(0,0,c.width,c.height).data; let sum = 0, n = 0;
  for(let i=0;i<px.length;i+=4*97){ sum += px[i]+px[i+1]+px[i+2]; n += 3; }
  if(sum/n < 110){ g.globalCompositeOperation = 'difference'; g.fillStyle = '#fff'; g.fillRect(0,0,c.width,c.height); }
  const w = await Tesseract.createWorker(['eng','por'], 1, {logger:m=>{ if(m.status==='recognizing text') onStep(Math.round(m.progress*100)); }});
  try{ return (await w.recognize(c)).data.text.replace(/\n{2,}/g,'\n').trim(); }
  finally{ w.terminate(); }
}

// ── Peças de tela ──
const kbCard = (h, st) => `<div style="background:#fff;border:1px solid var(--gray4);border-radius:12px;padding:14px;margin-bottom:12px;box-shadow:var(--shadow);${st||''}">${h}</div>`;
const kbTag = t => `<span style="font-size:11px;font-weight:600;color:var(--gray7);background:var(--gray3);border-radius:10px;padding:2px 8px;white-space:nowrap">${kbEsc(t)}</span>`;
const kbEmpty = (i,t,s) => `<div style="text-align:center;padding:40px 16px;color:var(--gray7)"><div style="font-size:38px;margin-bottom:8px">${i}</div><div style="font-size:15px;font-weight:600">${t}</div><div style="font-size:13px;margin-top:4px">${s||''}</div></div>`;
const kbBtn = (t, fn, cls, st) => `<button type="button" class="btn ${cls||''}" onclick="${fn}" style="justify-content:center;${st||''}">${t}</button>`;
const kbRed = 'color:#C0392B;border-color:#F1948A;';
const kbImgTag = x => x.img ? `<img data-kbimg="${x.id}" alt="Foto enviada" onclick="kbZoom('${x.id}')" style="display:block;width:100%;max-height:340px;object-fit:contain;border-radius:10px;margin-top:10px;background:var(--gray2);min-height:90px;cursor:zoom-in">` : '';
const kbArea_ = `width:100%;padding:12px;border:1.5px solid var(--gray4);border-radius:10px;font-size:16px;font-family:var(--font);line-height:1.4;resize:vertical`;
const KB_ST = {pending:['Em análise','var(--gray3)','var(--gray8)'], adjust:['Ajustar','#FFF3CD','#856404'], approved:['Aprovado','var(--green-light)','var(--green)'], denied:['Não aprovado','#FADBD8','#C0392B'], dup:['Repetido','var(--gray3)','var(--gray8)']};
const kbKind = x => ({know:x.title, review:'Review de cliente', sale:`${x.label} × ${x.qty}`, redeem:`Troca: ${x.label}`})[x.k];

function kbLoadImages(root){
  root.querySelectorAll('img[data-kbimg]').forEach(im=>{
    const id = 'kb_'+im.dataset.kbimg;
    if(feedImgCache[id]){ im.src = feedImgCache[id]; return; }
    db.collection('feed_img').doc(id).get().then(d=>{ if(d.exists){ feedImgCache[id] = d.data().data; im.src = feedImgCache[id]; } }).catch(e=>console.warn('kb img', e));
  });
}
function kbZoom(id){ kbOpen(`<img src="${feedImgCache['kb_'+id]||''}" alt="Foto enviada" style="width:100%;border-radius:10px"><div class="modal-actions">${kbBtn('Fechar',"closeModal('modal-kb')")}</div>`); }
function kbOpen(html){ const b = kbEl('kb-modal-body'); b.innerHTML = html; b.parentElement.scrollTop = 0; openModal('modal-kb'); kbLoadImages(b); }

// ── Página ──
function kbRender(){
  if(!kbAllowed()) return;
  kbStart(); kbDirty = false;
  const el = kbEl('kb-body');
  if(!kbLoaded){ el.innerHTML = kbEmpty('📚', kbError || 'Carregando…'); return; }
  const wait = kbList().filter(x=>x.st==='pending' && x.k!=='redeem').length, red = kbList('redeem').filter(x=>x.st==='pending').length;
  const tabs = kbAs ? [['bank','Banco'],['mine','Meus pontos'],['rank','Ranking']] : [['wait','Aguardando',wait],['bank','Banco'],['rank','Ranking'],['redeem','Trocas',red],['cfg','Ajustes']];
  if(!tabs.some(t=>t[0]===kbTab)) kbTab = tabs[0][0];
  const opts = `<option value="">Manager</option>` + kbStaff().map(([id,u])=>`<option value="${kbEsc(id)}"${id===kbAs?' selected':''}>${kbEsc(u.name)}</option>`).join('');
  el.innerHTML = `
    <div style="background:#FFF8E1;border:1.5px dashed #F39C12;border-radius:12px;padding:12px;margin-bottom:14px;font-size:13px;line-height:1.45;color:#6B5300">
      <b>🔒 Em teste. Só você vê esta tela.</b> Nada aqui avisa a equipe.
      <label style="display:flex;align-items:center;gap:8px;margin-top:8px;font-weight:600">Ver como
        <select id="kb-as" onchange="kbSetAs(this.value)" style="flex:1;min-width:0;min-height:44px;padding:8px 10px;border:1.5px solid var(--gray4);border-radius:10px;font-size:16px;font-family:var(--font);background:#fff;color:var(--gray9)">${opts}</select></label>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:14px;flex-wrap:wrap">${tabs.map(([k,l,n])=>`<button class="req-filter-btn${kbTab===k?' active':''}" onclick="kbSetTab('${k}')" style="flex-shrink:0">${l}${n?` <span class="req-cnt">${n}</span>`:''}</button>`).join('')}</div>
    <div id="kb-main">${({wait:kbViewWait, bank:kbViewBank, rank:kbViewRank, redeem:kbViewRedeem, cfg:kbViewCfg, mine:kbViewMine})[kbTab]()}</div>`;
  if(kbTab==='bank') kbRenderList();
  kbLoadImages(el);
}
function kbSetTab(t){ kbTab = t; kbRender(); }
function kbSetAs(uid){ kbAs = uid; kbTab = uid ? 'bank' : 'wait'; kbRender(); window.scrollTo(0,0); }

// ── Banco ──
function kbProgress(uid){
  const bal = kbBalance(uid), prizes = [...kbCfg.prizes].sort((a,b)=>a.p-b.p), next = prizes.find(p=>p.p>bal) || prizes[prizes.length-1];
  if(!next) return kbCard(`<b>Seus pontos: ${String(bal).replace('.',',')}</b>`);
  const miss = Math.round((next.p-bal)*100)/100;
  return kbCard(`<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px"><b style="font-size:15px">Seus pontos</b><span style="font-size:14px"><b style="font-size:22px">${String(bal).replace('.',',')}</b> de ${next.p}</span></div>
    <div style="height:12px;background:var(--gray3);border-radius:8px;overflow:hidden"><div style="height:100%;width:${Math.max(0,Math.min(100,bal/next.p*100))}%;background:var(--green)"></div></div>
    <div style="font-size:13px;color:var(--gray7);margin-top:9px">${miss>0 ? `Falta${miss===1?'':'m'} ${kbPts(miss)} para: ${kbEsc(next.n)}` : `Você já pode trocar por: ${kbEsc(next.n)}`}</div>`);
}
function kbViewBank(){
  const areas = ['*', ...new Set([...state.sections, ...kbList('know').filter(x=>x.st==='approved').map(x=>x.area)])];
  return (kbAs ? kbProgress(kbAs) + `<div style="display:flex;gap:8px;margin-bottom:12px">${kbBtn('✏️ Compartilhar conhecimento','kbOpenKnow()','btn-primary','flex:1')}${kbBtn('⭐ Enviar review','kbOpenReview()','','flex:1')}</div>`
      : `<div style="margin-bottom:12px">${kbBtn('＋ Adicionar direto ao banco','kbOpenKnow()','btn-primary','width:100%')}</div>`) + `
    <input type="search" id="kb-q" aria-label="Buscar no banco" value="${kbEsc(kbQuery)}" oninput="kbQuery=this.value;kbRenderList()" placeholder="🔍 Buscar no banco" style="width:100%;padding:12px;border:1.5px solid var(--gray4);border-radius:10px;font-size:16px;font-family:var(--font);margin-bottom:12px">
    <div style="display:flex;gap:6px;margin-bottom:12px;overflow-x:auto;padding-bottom:2px">${areas.map((a,i)=>`<button class="req-filter-btn${kbArea===a?' active':''}" onclick="kbPickArea(${i})" data-area="${kbEsc(a)}" style="flex-shrink:0">${a==='*'?'Tudo':kbEsc(a)}</button>`).join('')}</div>
    <div id="kb-list"></div>`;
}
function kbPickArea(i){ kbArea = document.querySelectorAll('#kb-main [data-area]')[i].dataset.area; kbRender(); }
function kbRenderList(){
  const q = kbNorm(kbQuery).split(' ').filter(Boolean);
  const all = kbList('know').filter(x=>x.st==='approved'), items = all.filter(x=>(kbArea==='*' || x.area===kbArea) && q.every(w=>kbNorm(kbText(x)+' '+x.area).includes(w))).sort((a,b)=>b.ts-a.ts);
  const el = kbEl('kb-list');
  el.innerHTML = items.map(x=>kbCard(`<div style="display:flex;justify-content:space-between;align-items:center">${kbTag(x.area)}${kbAs?'':`<span style="display:flex;gap:4px"><button onclick="kbOpenKnow('${x.id}')" aria-label="Editar" style="background:none;border:none;cursor:pointer;font-size:15px;min-width:40px;min-height:40px">✏️</button><button onclick="kbDelete('${x.id}')" aria-label="Apagar" style="background:none;border:none;cursor:pointer;font-size:15px;min-width:40px;min-height:40px">🗑️</button></span>`}</div>
      <div style="font-weight:700;font-size:15px;margin-top:6px">${kbEsc(x.title)}</div><div style="font-size:14px;line-height:1.45;margin-top:4px;color:var(--gray8);word-break:break-word">${kbEsc(x.text)}</div>${kbImgTag(x)}
      <div style="font-size:12px;color:var(--gray7);margin-top:10px">Compartilhado por ${kbEsc(kbName(x.uid))}</div>`)).join('')
    || (all.length ? kbEmpty('🔍','Nada encontrado','Tente outra palavra ou outra área.') : kbEmpty('📚','O banco ainda está vazio', kbAs ? 'Mande o primeiro conhecimento.' : 'O que você aprovar aparece aqui.'));
  kbLoadImages(el);
}

// ── Envio de conhecimento ──
function kbGuide(){
  const row = (i,a,b)=>`<div style="display:flex;gap:9px;padding:9px 0;border-top:1px solid var(--gray3);font-size:14px;line-height:1.4"><span>${i}</span><div><b>${a}</b><div style="font-size:13px;color:var(--gray7)">${b}</div></div></div>`;
  kbOpen(`<div class="modal-title">💡 O que enviar</div><div style="background:#FFF8E1;border:1px solid #FFE082;border-radius:10px;padding:12px;margin:10px 0 14px;font-size:14px;line-height:1.45"><b>Pergunte a si mesmo</b><br>Um colega novo saberia o que fazer só de ler isto?</div>
    <div style="font-weight:700;color:var(--green);margin-bottom:6px">Vale ponto</div>${row('✅','Regra do cardápio','Ex.: pizza salgada pequena não pode ser meio a meio.')}${row('✅','Jeito certo de fazer uma tarefa','Ex.: os passos para fechar a sua estação, na ordem.')}${row('✅','Resposta para dúvida de cliente','Ex.: o que responder a quem pede sem glúten.')}
    <div style="font-weight:700;color:#C0392B;margin:14px 0 6px">Não vale ponto</div>${row('❌','Opinião ou gosto','Ex.: "a melhor pizza é a de calabresa".')}${row('❌','Frase sem explicação','Ex.: "cuidado com o forno".')}${row('❌','O que já está no banco','O ponto é de quem mandou primeiro.')}
    <div style="font-size:13px;color:var(--gray7);margin-top:12px">Recados e problemas vão direto para o manager.</div>
    <div class="modal-actions">${kbBtn('Entendi','kbKnowForm()','btn-primary')}</div>`);
}
function kbOpenKnow(id){
  const x = id ? kbE[id] : {};
  kbForm = {id, area:x.area || (kbAs && state.users[kbAs]?.section) || state.sections[0], title:x.title||'', text:x.text||'', note:x.st==='adjust'?x.note:'', photo:null, warned:false};
  let seen = true;
  if(kbAs && !id){ try{ seen = localStorage.getItem('pf_kb_guide_'+kbAs); localStorage.setItem('pf_kb_guide_'+kbAs,'1'); }catch(e){} }
  if(seen) kbKnowForm(); else kbGuide();
}
function kbKeep(){ if(kbEl('kb-title')){ kbForm.title = kbEl('kb-title').value; kbForm.text = kbEl('kb-text').value; kbForm.area = kbEl('kb-area').value; } }
function kbKnowForm(){
  const f = kbForm;
  kbOpen(`<div class="modal-title">${f.id?'Editar conhecimento':'Compartilhar conhecimento'}</div><div class="modal-sub">${kbAs?'🔒 Só o manager vê seu envio até ele ser aprovado.':'Entra direto no banco para a equipe estudar.'}</div>
    ${f.note?`<div style="background:#FFF3CD;border-radius:10px;padding:10px 12px;margin-bottom:14px;font-size:14px;color:#6B5300"><b>O manager pediu:</b> ${kbEsc(f.note)}</div>`:''}
    ${kbAs?`<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;margin-bottom:14px;background:#FFF8E1;border:1px solid #FFE082;border-radius:10px;font-size:13px;line-height:1.4"><span>💡 Envie algo que ajude um colega novo no trabalho.</span><button type="button" onclick="kbKeep();kbGuide()" style="background:none;border:none;color:#C0392B;font-weight:700;font-size:13px;font-family:var(--font);white-space:nowrap;margin-left:auto;min-height:40px;cursor:pointer">Ver exemplos</button></div>`:''}
    <div class="field"><label for="kb-area">Área</label><select id="kb-area">${[...new Set([...state.sections,'Geral',f.area])].map(s=>`<option${s===f.area?' selected':''}>${kbEsc(s)}</option>`).join('')}</select></div>
    <div class="field"><label for="kb-title">Título</label><input type="text" id="kb-title" maxlength="80" value="${kbEsc(f.title)}" placeholder="ex: Meio a meio na pizza pequena"></div>
    <div class="field"><label for="kb-text">O que você quer ensinar?</label><textarea id="kb-text" rows="4" maxlength="800" placeholder="Diga o que fazer, quando vale e por quê." style="${kbArea_}">${String(f.text).replace(/&/g,'&amp;').replace(/</g,'&lt;')}</textarea></div>
    <div class="field"><label for="kb-photo">📷 Foto (opcional)</label><input type="file" id="kb-photo" accept="image/*" onchange="kbPickPhoto(this)"><div id="kb-prev">${f.photo?`<img src="${f.photo}" alt="" style="max-width:100%;max-height:160px;border-radius:8px;margin-top:8px">`:''}</div></div>
    <div id="kb-warn"></div>
    <div class="modal-actions">${kbBtn('Cancelar',"closeModal('modal-kb')")}<button type="button" class="btn btn-primary" id="kb-send" onclick="kbSendKnow()">${kbAs?'Enviar':'Salvar'}</button></div>`);
}
async function kbPickPhoto(inp){
  const f = inp.files && inp.files[0]; if(!f) return;
  try{ kbForm.photo = kbShrink(await kbImage(f)); kbEl('kb-prev').innerHTML = `<img src="${kbForm.photo}" alt="" style="max-width:100%;max-height:160px;border-radius:8px;margin-top:8px">`; }
  catch(e){ showToast('Não consegui ler essa imagem'); inp.value = ''; }
}
async function kbSaveImg(id, data){
  if(data.length > 900000) throw new Error('imagem grande');
  await db.collection('feed_img').doc('kb_'+id).set({data}); feedImgCache['kb_'+id] = data;
}
async function kbSendKnow(){
  kbKeep();
  const f = kbForm, title = f.title.trim(), text = f.text.trim();
  if(!title || text.length<10){ showToast('Escreva o título e a explicação'); return; }
  // a equipe só é avisada do que já é público; envio pendente de outra pessoa não aparece
  const same = kbList('know').find(x=>x.id!==f.id && x.st==='approved' && kbSimilar(title+' '+text, kbText(x))>=0.6);
  if(same && !f.warned){
    f.warned = true;
    kbEl('kb-warn').innerHTML = `<div style="background:#FFF3CD;border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.45;color:#6B5300"><b>⚠️ Parece que isto já está no banco:</b> ${kbEsc(same.title)}. Se for diferente, toque de novo para ${kbAs?'enviar':'salvar'}.</div>`;
    return;
  }
  const btn = kbEl('kb-send'); btn.disabled = true;
  const id = f.id || kbNewId(), old = f.id ? kbE[f.id] : null;
  const x = {k:'know', area:f.area, title, text};
  if(!old) Object.assign(x, kbAs ? {uid:kbAs, ts:Date.now(), st:'pending', test:true} : {uid:'', ts:Date.now(), st:'approved', pts:0});
  else if(kbAs) Object.assign(x, {st:'pending', note:''});   // o horário do primeiro envio continua valendo
  try{ if(f.photo){ await kbSaveImg(id, f.photo); x.img = true; } }
  catch(e){ showToast('Não foi possível salvar a foto'); btn.disabled = false; return; }
  if(await kbPut(id, x, kbAs ? 'Enviado! O manager vai conferir ⏳' : 'Salvo no banco ✅')) closeModal('modal-kb'); else btn.disabled = false;
}

// ── Envio de review ──
function kbOpenReview(){
  kbForm = {review:true};
  kbOpen(`<div class="modal-title">⭐ Enviar review</div><div class="modal-sub">Mande um print do review em que o cliente cita o seu nome. O app lê a imagem e procura o nome.</div>
    <div class="field"><label for="kb-photo">Print do review</label><input type="file" id="kb-photo" accept="image/*" onchange="kbPickReview(this)"></div>
    <div id="kb-read" aria-live="polite"></div>
    <div class="modal-actions">${kbBtn('Cancelar',"closeModal('modal-kb')")}<button type="button" class="btn btn-primary" id="kb-send" onclick="kbSendReview()" disabled>Enviar</button></div>`);
}
async function kbPickReview(inp){
  const f = inp.files && inp.files[0]; if(!f) return;
  const form = kbForm, live = ()=>kbForm===form && form.file===f && kbEl('kb-read');
  form.file = f; form.photo = null; kbEl('kb-send').disabled = true;
  const box = (h,bg,c)=>{ if(live()) kbEl('kb-read').innerHTML = `${form.photo?`<img src="${form.photo}" alt="Print do review" style="max-width:100%;max-height:220px;border-radius:8px;display:block;margin-bottom:10px">`:''}<div style="background:${bg};color:${c};border-radius:10px;padding:10px 12px;font-size:14px;line-height:1.45">${h}</div>`; };
  let img;
  try{ img = await kbImage(f); form.photo = kbShrink(img); }
  catch(e){ box('Não consegui abrir essa imagem. Tente outro print.','#FADBD8','#922B21'); return; }
  box('Lendo o review… Na primeira vez pode demorar um pouco mais.','var(--gray2)','var(--gray8)');
  try{ form.text = (await kbReadReview(img, p=>box(`Lendo o review… ${p}%`,'var(--gray2)','var(--gray8)'))).slice(0,2500); }
  catch(e){ console.warn('ocr', e); form.text = ''; form.failed = true; }
  if(!live()) return;
  const n = kbFindNames(form.text), me = kbAs;
  form.match = n.exact.includes(me) ? 'exact' : n.close.includes(me) ? 'close' : 'none';
  const read = form.text ? `<details style="margin-top:8px"><summary style="cursor:pointer;font-weight:600">Ver o texto lido</summary><div style="margin-top:6px;font-size:13px">${kbEsc(form.text)}</div></details>` : '';
  const others = n.exact.filter(u=>u!==me).map(kbName).join(', ');
  if(form.match==='exact') box(`<b>✅ Achei o nome ${kbEsc(kbName(me))} no review.</b> O manager confere e dá o ponto.${read}`,'var(--green-light)','#145A32');
  else if(form.match==='close') box(`<b>Achei um nome parecido com ${kbEsc(kbName(me))}.</b> O manager vai conferir a imagem.${read}`,'#FFF3CD','#6B5300');
  else box(`<b>${form.text?`Não achei o nome ${kbEsc(kbName(me))} neste review.`:'Não consegui ler esta imagem.'}</b> ${others?`O nome citado é ${kbEsc(others)}. `:''}Só vale ponto com o seu nome. Se ele está na imagem, envie para o manager conferir.${read}`,'#FFF3CD','#6B5300');
  const b = kbEl('kb-send'); b.disabled = false; b.textContent = form.match==='none' ? 'Enviar para conferir' : 'Enviar';
}
async function kbSendReview(){
  const f = kbForm, btn = kbEl('kb-send'); btn.disabled = true;
  const id = kbNewId();
  try{ await kbSaveImg(id, f.photo); }catch(e){ showToast('Não foi possível salvar a foto'); btn.disabled = false; return; }
  if(await kbPut(id, {k:'review', uid:kbAs, text:f.text||'', match:f.match, img:true, ts:Date.now(), st:'pending', test:true}, 'Enviado! O manager vai conferir ⏳')) closeModal('modal-kb'); else btn.disabled = false;
}

// ── Aprovação (manager) ──
function kbViewWait(){
  const list = kbList().filter(x=>x.st==='pending' && x.k!=='redeem').sort((a,b)=>a.ts-b.ts);
  if(!list.length) return kbEmpty('✅','Nada para conferir','Para testar, escolha um funcionário em "Ver como" e mande um conhecimento ou um review.');
  return list.map(x=>{
    const first = kbFirst(x), rev = x.k==='review', pts = rev ? kbCfg.review : kbCfg.know;
    const head = `<div style="display:flex;align-items:center;gap:10px">${feedAvatar(kbName(x.uid))}<div><div style="font-weight:700;font-size:14px">${kbEsc(kbName(x.uid))}</div><div style="font-size:12px;color:var(--gray7)">${kbWhen(x.ts)}</div></div><div style="margin-left:auto">${kbTag(rev?'⭐ Review':x.area)}</div></div>`;
    const note = (h,ok)=>`<div style="margin-top:10px;padding:10px 12px;background:${ok?'var(--green-light)':'#FFF3CD'};border-radius:8px;font-size:13px;line-height:1.45;color:${ok?'#145A32':'#6B5300'}">${h}</div>`;
    let body = rev ? kbImgTag(x) + (x.text?`<details style="margin-top:8px;font-size:13px"><summary style="cursor:pointer;font-weight:600">Texto que o app leu</summary><div style="margin-top:6px;line-height:1.45">${kbEsc(x.text)}</div></details>`:'')
      : `<div style="font-weight:700;font-size:15px;margin-top:12px">${kbEsc(x.title)}</div><div style="font-size:14px;line-height:1.45;margin-top:4px;color:var(--gray8);word-break:break-word">${kbEsc(x.text)}</div>${kbImgTag(x)}`;
    if(rev) body += x.match==='exact' ? note(`✅ O app achou o nome <b>${kbEsc(kbName(x.uid))}</b>. Confira se ele está no texto do review, e não no nome do cliente.`,true)
      : x.match==='close' ? note(`⚠️ O app achou só um nome parecido com <b>${kbEsc(kbName(x.uid))}</b>.`) : note(`⚠️ O app não achou o nome <b>${kbEsc(kbName(x.uid))}</b>. Sem o nome, não vale ponto.`);
    if(first) body += note(`<b>⚠️ Parece repetido</b><br>${rev?'Já existe um review parecido desta pessoa':`${kbEsc(kbName(first.uid))} mandou primeiro`}, em ${kbWhen(first.ts)}.${rev?'':' O ponto fica com quem mandou primeiro.'} <button type="button" onclick="kbCompare('${x.id}','${first.id}')" style="background:none;border:none;color:inherit;font-weight:700;text-decoration:underline;font-family:var(--font);font-size:13px;cursor:pointer;padding:6px 0">Comparar</button>`);
    const W = 'width:100%;margin-top:10px', bad = first ? 'dup' : 'denied', doubt = first || (rev && x.match==='none');
    const acts = doubt
      ? kbBtn(first?'Recusar como repetido':'Recusar: sem o nome',`kbDecide('${x.id}','${bad}')`,'',W+';'+kbRed) + kbBtn(`${first?'Não é igual':'O nome está na imagem'}, aprovar e dar ${kbPts(pts)}`,`kbDecide('${x.id}','approved')`,'','width:100%;margin-top:8px')
      : kbBtn(`✅ Aprovar e dar ${kbPts(pts)}`,`kbDecide('${x.id}','approved')`,'btn-green',W) + `<div style="display:flex;gap:8px;margin-top:8px">${rev?'':kbBtn('✏️ Pedir ajuste',`kbAskAdjust('${x.id}')`,'','flex:1')}${kbBtn('❌ Recusar',`kbDecide('${x.id}','denied')`,'','flex:1;'+kbRed)}</div>`;
    return kbCard(head+body+acts, 'border:1.5px dashed #F39C12');
  }).join('');
}
function kbCompare(a, b){
  const one = (id,l)=>{ const x = {id,...kbE[id]}; return kbCard(`<div style="font-size:12px;color:var(--gray7)">${l}: <b>${kbEsc(kbName(x.uid))}</b>, ${kbWhen(x.ts)}</div>${x.title?`<div style="font-weight:700;margin-top:6px">${kbEsc(x.title)}</div>`:''}<div style="font-size:14px;line-height:1.45;margin-top:4px">${kbEsc(x.text)}</div>${kbImgTag(x)}`); };
  kbOpen(`<div class="modal-title" style="margin-bottom:12px">Comparar envios</div>${one(b,'Primeiro')}${one(a,'Depois')}<div class="modal-actions">${kbBtn('Fechar',"closeModal('modal-kb')")}</div>`);
}
function kbDecide(id, st){
  const x = kbE[id]; if(!x || x.st!=='pending') return;
  const pts = st==='approved' ? (x.k==='review' ? kbCfg.review : kbCfg.know) : 0;
  return kbPut(id, {st, pts, dts:Date.now()}, st==='approved' ? `Aprovado: ${kbPts(pts)} para ${kbName(x.uid)} ✅` : 'Recusado');
}
function kbAskAdjust(id){
  kbOpen(`<div class="modal-title">Pedir ajuste</div><div class="modal-sub">${kbEsc(kbName(kbE[id].uid))} vai ver este recado e pode mandar de novo.</div><div class="field"><label for="kb-note">O que falta?</label><textarea id="kb-note" rows="3" maxlength="200" placeholder="ex: diga em quais tamanhos isso vale" style="${kbArea_}"></textarea></div><div class="modal-actions">${kbBtn('Cancelar',"closeModal('modal-kb')")}${kbBtn('Pedir ajuste',`kbSendAdjust('${id}')`,'btn-primary')}</div>`);
}
async function kbSendAdjust(id){
  const note = kbEl('kb-note').value.trim(); if(!note){ showToast('Escreva o que falta'); return; }
  if(await kbPut(id, {st:'adjust', note}, 'Ajuste pedido')) closeModal('modal-kb');
}
async function kbDelete(id){
  const x = kbE[id]; if(!x || !confirm(`Apagar "${kbKind(x)}"?${x.pts?` ${kbName(x.uid)} perde ${kbPts(x.pts)}.`:''}`)) return;
  if(await kbSave({e:{[id]:firebase.firestore.FieldValue.delete()}}, 'Apagado') && x.img) db.collection('feed_img').doc('kb_'+id).delete().catch(()=>{});
}

// ── Pontos ──
function kbRow(x, del){
  const [l,bg,c] = x.k==='redeem' && x.st==='approved' ? ['Entregue',...KB_ST.approved.slice(1)] : KB_ST[x.st], sub = x.st==='adjust' ? `O manager pediu: ${kbEsc(x.note)}` : x.st==='dup' ? 'Já tinha sido enviado antes' : kbWhen(x.ts);
  return kbCard(`<div style="display:flex;align-items:center;gap:10px"><div style="min-width:0"><div style="font-weight:700;font-size:14px;word-break:break-word">${kbEsc(kbKind(x))}</div><div style="font-size:12px;color:var(--gray7);margin-top:2px">${sub}</div></div>
    <div style="margin-left:auto;display:flex;align-items:center;gap:6px;flex-shrink:0"><span style="font-size:12px;font-weight:700;color:${c};background:${bg};border-radius:12px;padding:3px 9px">${x.st==='approved' && x.k!=='redeem' ? '+'+kbPts(x.pts||0) : l}</span>
    ${kbAs && x.k==='know' && x.st==='adjust' ? kbBtn('Editar',`kbOpenKnow('${x.id}')`,'btn-sm') : ''}${del ? `<button onclick="closeModal('modal-kb');kbDelete('${x.id}')" aria-label="Apagar" style="background:none;border:none;cursor:pointer;font-size:15px;min-width:40px;min-height:40px">🗑️</button>`:''}</div></div>`,'margin-bottom:8px');
}
function kbViewMine(){
  const bal = kbBalance(kbAs), mine = kbList().filter(x=>x.uid===kbAs).sort((a,b)=>b.ts-a.ts);
  return kbProgress(kbAs) + `<div style="font-weight:700;font-size:15px;margin:16px 0 10px">Prêmios</div>` +
    (kbCfg.prizes.map((p,i)=>kbCard(`<div style="display:flex;align-items:center;gap:10px"><div><div style="font-weight:700">${kbEsc(p.n)}</div><div style="font-size:12px;color:var(--gray7)">${kbPts(p.p)}</div></div><button class="btn btn-primary btn-sm" style="margin-left:auto" onclick="kbRedeem(${i})" ${bal>=p.p?'':'disabled aria-disabled="true"'}>${bal>=p.p?'Trocar':'Faltam '+String(Math.round((p.p-bal)*100)/100).replace('.',',')}</button></div>`,'margin-bottom:8px')).join('') || '<div style="font-size:13px;color:var(--gray7)">Nenhum prêmio cadastrado.</div>') +
    `<div style="font-weight:700;font-size:15px;margin:18px 0 10px">Meus lançamentos</div>` + (mine.map(x=>kbRow(x)).join('') || kbEmpty('⭐','Nada ainda','Mande um conhecimento ou um review para ganhar pontos.'));
}
function kbRedeem(i){
  const p = kbCfg.prizes[i]; if(!p || kbBalance(kbAs)<p.p) return;
  if(confirm(`Trocar ${kbPts(p.p)} por ${p.n}?`)) kbPut(kbNewId(), {k:'redeem', uid:kbAs, label:p.n, pts:-p.p, ts:Date.now(), st:'pending', test:true}, 'Pedido enviado ao manager 🎉');
}
// Ranking: soma o que foi ganho no período. Trocar por prêmio não derruba ninguém de posição.
const KB_KINDS = [['know','📚','Conhecimento'],['review','⭐','Review'],['sale','🍽️','Vendas']];
function kbSince(){
  const d = new Date(); d.setHours(0,0,0,0);
  if(kbPeriod==='week') d.setDate(d.getDate()-(d.getDay()+6)%7); else if(kbPeriod==='month') d.setDate(1); else return 0;
  return d.getTime();
}
function kbRanking(){
  const from = kbSince(), by = {};
  kbList().filter(x=>x.uid && x.k!=='redeem' && x.st==='approved' && x.ts>=from).forEach(x=>{
    const r = by[x.uid] = by[x.uid] || {id:x.uid, t:0, know:0, review:0, sale:0}; r.t += x.pts||0; r[x.k] += x.pts||0; });
  const rows = Object.values(by).filter(r=>r.t>0 && state.users[r.id]).map(r=>{ ['t','know','review','sale'].forEach(k=>{ r[k] = Math.round(r[k]*100)/100; }); return r; })
    .sort((a,b)=>b.t-a.t || kbName(a.id).localeCompare(kbName(b.id),'pt'));
  rows.forEach((r,i)=>{ r.pos = i && rows[i-1].t===r.t ? rows[i-1].pos : i+1; });   // empate divide a posição
  return rows;
}
function kbViewRank(){
  const rows = kbRanking(), top = rows[0]?.t || 1;
  const row = r=>`<div style="display:flex;align-items:center;gap:10px"><span style="width:28px;text-align:center;font-weight:800;font-size:${r.pos<4?20:15}px;flex-shrink:0">${['🥇','🥈','🥉'][r.pos-1]||r.pos}</span>${feedAvatar(kbName(r.id))}
      <div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:14px">${kbEsc(kbName(r.id))}${r.id===kbAs?' (você)':''}</b><b style="font-size:14px;white-space:nowrap">${kbPts(r.t)}</b></div>
      <div style="height:7px;background:var(--gray3);border-radius:5px;overflow:hidden;margin:6px 0"><div style="height:100%;width:${r.t/top*100}%;background:var(--green)"></div></div>
      <div style="font-size:12px;color:var(--gray7);display:flex;gap:12px;flex-wrap:wrap">${KB_KINDS.filter(k=>r[k[0]]).map(k=>`<span>${k[1]} ${k[2]} ${String(r[k[0]]).replace('.',',')}</span>`).join('')}</div></div></div>`;
  return (kbAs ? '' : `<div style="margin-bottom:12px">${kbBtn('＋ Lançar venda','kbOpenSale()','btn-primary','width:100%')}</div>`)
    + `<div style="display:flex;gap:6px;margin-bottom:12px">${[['week','Esta semana'],['month','Este mês'],['all','Desde o início']].map(([k,l])=>`<button class="req-filter-btn${kbPeriod===k?' active':''}" style="padding:8px 12px" onclick="kbPeriod='${k}';kbRender()">${l}</button>`).join('')}</div>`
    + (rows.map(r=>kbAs ? kbCard(row(r), r.id===kbAs?'border-color:var(--green);margin-bottom:8px':'margin-bottom:8px')
        : `<button type="button" onclick="kbPerson('${kbEsc(r.id)}')" style="display:block;width:100%;text-align:left;font-family:var(--font);color:var(--gray9);cursor:pointer;background:#fff;border:1px solid var(--gray4);border-radius:12px;padding:14px;margin-bottom:8px;box-shadow:var(--shadow)">${row(r)}</button>`).join('')
      || kbEmpty('🏆','Ninguém pontuou neste período', kbAs?'':'Aprove um envio ou lance uma venda.'))
    + (rows.length?'<div style="font-size:12px;color:var(--gray7);line-height:1.45;margin-top:10px">Trocar pontos por prêmio não muda a posição no ranking.</div>':'');
}
function kbPerson(uid){
  kbOpen(`<div class="modal-title">${kbEsc(kbName(uid))}</div><div class="modal-sub">Saldo: ${kbPts(kbBalance(uid))}</div>${kbList().filter(x=>x.uid===uid).sort((a,b)=>b.ts-a.ts).map(x=>kbRow(x,true)).join('')}<div class="modal-actions">${kbBtn('Fechar',"closeModal('modal-kb')")}</div>`);
}
function kbOpenSale(){
  if(!kbCfg.sales.length){ showToast('Cadastre um tipo de venda em Ajustes'); return; }
  kbOpen(`<div class="modal-title">Lançar venda</div><div class="modal-sub">Os pontos entram na hora.</div>
    <div class="field"><label for="kb-s-uid">Quem vendeu</label><select id="kb-s-uid">${kbStaff().map(([id,u])=>`<option value="${kbEsc(id)}">${kbEsc(u.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="kb-s-item">O que vendeu</label><select id="kb-s-item" onchange="kbSalePts()">${kbCfg.sales.map((s,i)=>`<option value="${i}">${kbEsc(s.n)} (${kbPts(s.p)})</option>`).join('')}</select></div>
    <div class="field"><label for="kb-s-qty">Quantidade</label><input type="text" id="kb-s-qty" inputmode="numeric" value="1" oninput="kbSalePts()"></div>
    <div id="kb-s-sum" style="font-weight:700;font-size:15px"></div>
    <div class="modal-actions">${kbBtn('Cancelar',"closeModal('modal-kb')")}<button type="button" class="btn btn-primary" id="kb-send" onclick="kbSendSale()">Lançar</button></div>`);
  kbSalePts();
}
function kbSaleNow(){ const s = kbCfg.sales[kbEl('kb-s-item').value], t = kbEl('kb-s-qty').value.trim(), q = /^\d{1,4}$/.test(t) ? +t : 0; return {s, q, p:Math.round(s.p*q*100)/100}; }
function kbSalePts(){ const v = kbSaleNow(); kbEl('kb-s-sum').textContent = v.q ? `Total: ${kbPts(v.p)}` : 'Digite a quantidade'; }
async function kbSendSale(){
  const v = kbSaleNow(), uid = kbEl('kb-s-uid').value; if(!v.q){ showToast('Digite a quantidade'); return; }
  kbEl('kb-send').disabled = true;
  if(await kbPut(kbNewId(), {k:'sale', uid, label:v.s.n, qty:v.q, pts:v.p, ts:Date.now(), st:'approved', test:true}, `${kbPts(v.p)} para ${kbName(uid)} ✅`)) closeModal('modal-kb'); else kbEl('kb-send').disabled = false;
}

// ── Trocas ──
function kbViewRedeem(){
  const l = kbList('redeem').sort((a,b)=>(a.st==='pending'?0:1)-(b.st==='pending'?0:1) || b.ts-a.ts);
  return l.map(x=>x.st==='pending' ? kbCard(`<div style="display:flex;align-items:center;gap:10px">${feedAvatar(kbName(x.uid))}<div><div style="font-weight:700;font-size:14px">${kbEsc(kbName(x.uid))} pediu: ${kbEsc(x.label)}</div><div style="font-size:12px;color:var(--gray7)">${kbWhen(x.ts)}, ${kbPts(-x.pts)}</div></div></div>
      <div style="display:flex;gap:8px;margin-top:12px">${kbBtn('✅ Entregue',`kbRedeemDone('${x.id}','approved')`,'btn-green','flex:1')}${kbBtn('Devolver pontos',`kbRedeemDone('${x.id}','denied')`,'','flex:1;'+kbRed)}</div>`,'border:1.5px dashed #F39C12')
    : kbCard(`<b style="font-size:14px">${kbEsc(kbName(x.uid))}: ${kbEsc(x.label)}</b><div style="font-size:12px;color:var(--gray7);margin-top:2px">${x.st==='approved'?'Entregue':'Pontos devolvidos'} em ${kbWhen(x.dts||x.ts)}</div>`,'margin-bottom:8px')).join('')
    || kbEmpty('🍰','Nenhuma troca pedida','Quando alguém trocar pontos por um prêmio, aparece aqui.');
}
function kbRedeemDone(id, st){ if(kbE[id]?.st==='pending') return kbPut(id, {st, dts:Date.now()}, st==='approved'?'Entrega confirmada ✅':'Pontos devolvidos'); }

// ── Ajustes ──
const kbInp = 'padding:10px;border:1.5px solid var(--gray4);border-radius:10px;font-size:16px;font-family:var(--font);min-width:0;';
const kbPair = (c,x) => `<div class="kb-${c}" style="display:flex;gap:8px;margin-bottom:8px"><input type="text" aria-label="Nome" maxlength="40" value="${kbEsc(x.n)}" placeholder="Nome" style="${kbInp}flex:1"><input type="text" aria-label="Pontos" inputmode="decimal" value="${kbEsc(String(x.p).replace('.',','))}" placeholder="Pontos" style="${kbInp}width:76px"><button type="button" class="btn btn-sm" onclick="this.parentElement.remove()" aria-label="Remover">✕</button></div>`;
function kbViewCfg(){
  const sec = (t,s,h)=>`<div class="settings-section"><div class="settings-title">${t}</div>${s?`<div style="font-size:13px;color:var(--gray7);line-height:1.45;margin-bottom:12px">${s}</div>`:''}${h}</div>`;
  const one = (id,l,v)=>`<label style="display:flex;align-items:center;gap:10px;margin-bottom:8px;font-size:14px;font-weight:600"><span style="flex:1">${l}</span><input type="text" id="${id}" inputmode="decimal" value="${kbEsc(String(v).replace('.',','))}" style="${kbInp}width:76px"></label>`;
  const add = c=>`<button type="button" class="btn btn-sm" onclick="this.insertAdjacentHTML('beforebegin',kbPair('${c}',{n:'',p:1}))">＋ Adicionar</button>`;
  return sec('Pontos por envio','',one('kb-c-know','Conhecimento aprovado',kbCfg.know)+one('kb-c-review','Review com o nome da pessoa',kbCfg.review))
    + sec('Vendas','Cada tipo de venda e quantos pontos vale uma unidade. Aceita fração, como 0,5 ou 0,25.',kbCfg.sales.map(x=>kbPair('sale',x)).join('')+add('sale'))
    + sec('Prêmios','Quantos pontos custa cada prêmio.',kbCfg.prizes.map(x=>kbPair('prize',x)).join('')+add('prize'))
    + sec('Outros jeitos de escrever o nome','O app já procura o primeiro nome no review. Se o cliente costuma escrever diferente, ponha aqui, separado por vírgula.',`<details><summary style="cursor:pointer;font-weight:600;font-size:14px;min-height:32px">Abrir a lista da equipe</summary>${kbStaff().map(([id,u])=>`<label style="display:flex;align-items:center;gap:10px;margin-top:8px;font-size:14px"><span style="width:92px;overflow-wrap:anywhere">${kbEsc(u.name)}</span><input type="text" class="kb-alias" data-uid="${kbEsc(id)}" maxlength="80" value="${kbEsc(kbCfg.alias?.[id]||'')}" style="${kbInp}flex:1"></label>`).join('')}</details>`)
    + kbBtn('Salvar ajustes','kbSaveCfg()','btn-primary','width:100%;margin-bottom:14px')
    + sec('Limpar os testes','Apaga envios, vendas, trocas e pontos. Os ajustes e o que você adicionou direto ao banco ficam.',kbBtn('Apagar os testes','kbClear()','',kbRed));
}
async function kbSaveCfg(){
  const pairs = c=>[...document.querySelectorAll('#kb-main .kb-'+c)].map(d=>{ const [n,p] = d.querySelectorAll('input'); return {n:n.value.trim(), p:kbNum(p.value)}; }).filter(x=>x.n || x.p);
  const cfg = {know:kbNum(kbEl('kb-c-know').value), review:kbNum(kbEl('kb-c-review').value), sales:pairs('sale'), prizes:pairs('prize'), alias:{}};
  if([cfg.know,cfg.review].some(isNaN) || [...cfg.sales,...cfg.prizes].some(x=>!x.n || !(x.p>0))){ showToast('Confira: falta um nome ou um número'); return; }
  document.querySelectorAll('#kb-main .kb-alias').forEach(i=>{ cfg.alias[i.dataset.uid] = i.value.trim(); });
  document.activeElement?.blur?.();
  if(await kbSave({cfg}, 'Ajustes salvos ✅')) kbRender();
}
async function kbClear(){
  const ids = kbList().filter(x=>x.test); if(!ids.length){ showToast('Não há testes para apagar'); return; }
  if(!confirm(`Apagar ${ids.length} lançamento${ids.length===1?'':'s'} de teste? Não dá para desfazer.`)) return;
  const e = {}; ids.forEach(x=>{ e[x.id] = firebase.firestore.FieldValue.delete(); });
  if(await kbSave({e}, 'Testes apagados')) ids.filter(x=>x.img).forEach(x=>db.collection('feed_img').doc('kb_'+x.id).delete().catch(()=>{}));
}

// ── Pergunta do dia no Mural (só na tela do Douglas, não é um post) ──
function kbRenderMural(){
  const el = kbEl('kb-mural');
  if(!kbAllowed()){ el.innerHTML = ''; return; }
  kbStart();
  const t = new Date(), q = KB_QUESTIONS[Math.floor((Date.UTC(t.getFullYear(),t.getMonth(),t.getDate()))/86400000) % KB_QUESTIONS.length], prize = [...kbCfg.prizes].sort((a,b)=>a.p-b.p)[0];
  el.innerHTML = kbCard(`<div style="display:flex;align-items:center;gap:10px">${feedAvatar('P F')}<div><div style="font-weight:700;font-size:14px">📚 Conhecimento do dia</div><div style="font-size:11px;color:var(--gray7)">🔒 Em teste, só você vê</div></div></div>
    <div style="margin-top:12px;font-size:16px;font-weight:700;line-height:1.35">Vamos compartilhar um novo conhecimento?</div><div style="margin-top:6px;font-size:14px;line-height:1.45;color:var(--gray8)"><b>${q[0]}:</b> ${q[1]}</div>
    <div style="margin:12px 0;padding:10px 12px;background:#FFF8E1;border:1px solid #FFE082;border-radius:10px;font-size:13px;line-height:1.45">⭐ Cada conhecimento aprovado vale <b>${kbPts(kbCfg.know)}</b>.${prize?`<br>🎁 Com <b>${kbPts(prize.p)}</b> você troca por: ${kbEsc(prize.n)}.`:''}</div>
    ${kbBtn('Compartilhar e ganhar ponto',"kbTab='bank';showPage('pg-kb')",'btn-primary','width:100%')}`,'border-color:#F39C12');
}

// ── Montagem ──
kbEl('pg-feed').insertAdjacentHTML('afterend', `<div id="pg-kb" class="screen page"><div class="page-header"><div><div class="page-title">📚 Banco de conhecimento</div><div class="page-sub">O que a equipe sabe, em um lugar só</div></div></div><div id="kb-body" style="max-width:720px"></div></div>`);
kbEl('feed-queue').insertAdjacentHTML('beforebegin', '<div id="kb-mural"></div>');
kbEl('toast').insertAdjacentHTML('beforebegin', '<div class="modal-overlay" id="modal-kb"><div class="modal"><div style="width:40px;height:4px;border-radius:2px;background:var(--gray4);margin:0 auto 16px"></div><div id="kb-modal-body"></div></div></div>');
kbEl('pg-kb').addEventListener('focusout', ()=>{ if(kbDirty) setTimeout(()=>{ if(kbDirty && !kbTyping()) kbRefresh(); }, 250); });
