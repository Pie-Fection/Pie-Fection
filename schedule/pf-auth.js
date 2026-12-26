// Pie·Fection — login com Firebase Authentication (Schedule e Candidaturas).
// A pessoa entra com o email dela, confirmado por um link. O documento members/{uid}
// liga essa conta ao usuário do Schedule ("roberto") e diz se está ativa e se é admin.
window.PFAuth = (()=>{
  const OWNER = 'douglas';
  const MIN_PASS = 6, MIN_PASS_ADMIN = 8;  // equipe: 6 números; admin: 8 caracteres ou mais
  const INVITE_DAYS = 7;
  const P = ()=>firebase.auth.Auth.Persistence;
  const db = ()=>firebase.firestore();
  const auth = ()=>{ const a = firebase.auth(); a.languageCode = 'pt'; return a; };
  const err = (code, message)=>Object.assign(new Error(message||code), {code});

  const normEmail = e => String(e||'').trim().toLowerCase();
  const validEmail = e => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e);
  const validUser = u => /^[a-z0-9._-]{1,40}$/.test(u);
  const retryable = e => /too-many-requests|network-request-failed/.test(e.code);

  // Devolve {user, admin, active, mustChange} da conta logada, ou null se não tiver acesso.
  async function member(){
    const u = auth().currentUser;
    if(!u) return null;
    const d = await db().collection('members').doc(u.uid).get({source:'server'});
    return d.exists && d.data().active === true ? d.data() : null;
  }

  async function login(email, pass, keep){
    email = normEmail(email);
    if(!validEmail(email)) throw err('pf/not-email');
    if(!pass) throw err('pf/wrong');
    await auth().setPersistence(keep ? P().LOCAL : P().SESSION);
    try{ await auth().signInWithEmailAndPassword(email, pass); }
    catch(e){ throw retryable(e) ? e : err('pf/wrong', e.code); }
    let m = await member();
    if(!m) m = await finishPending();
    if(!m || !auth().currentUser.emailVerified){
      const u = auth().currentUser, code = !u.emailVerified && (m || pending()) ? 'pf/unverified' : 'pf/inactive';
      if(code === 'pf/unverified') await sendVerification().catch(()=>{});
      await auth().signOut();
      throw err(code);
    }
    return m;
  }

  function loginMessage(e){
    if(e.code === 'pf/not-email') return 'Entre com o seu email.';
    if(e.code === 'pf/wrong') return 'Email ou senha incorretos.';
    if(e.code === 'pf/unverified') return 'Falta confirmar o seu email. Toque no link que mandamos (olhe no spam) e entre de novo.';
    if(e.code === 'pf/inactive') return 'Falta terminar o seu cadastro: abra de novo o link que o manager mandou no grupo e use este mesmo email e senha. Se já fez isso, fale com o manager.';
    if(e.code === 'auth/too-many-requests') return 'Muitas tentativas. Espere alguns minutos.';
    return 'Sem conexão com o servidor. Tente de novo.';
  }

  // Espera o Firebase restaurar a sessão salva neste aparelho.
  const ready = ()=>new Promise(res=>{ const off = auth().onAuthStateChanged(u=>{ off(); res(u); }); });

  // birthday no formato AAAA-MM-DD: estava aberto na internet, então não serve de senha.
  function passwordProblem(pass, user, admin, birthday){
    if(admin && pass.length < MIN_PASS_ADMIN) return 'A senha de admin precisa ter pelo menos ' + MIN_PASS_ADMIN + ' caracteres.';
    if(pass.length < MIN_PASS) return 'A senha precisa ter pelo menos ' + MIN_PASS + ' números.';
    const [y, m, d] = String(birthday||'').split('-');
    if(d && [d+m+y, m+d+y, y+m+d].some(x=>x === pass || x.replace(y, y.slice(2)) === pass)) return 'Não use a sua data de aniversário.';
    if(user && pass.toLowerCase().includes(user)) return 'A senha não pode conter o seu nome.';
    if(new Set(pass).size < (admin ? 4 : 3) || '01234567890 09876543210 abcdefghijklmnopqrstuvwxyz'.includes(pass.toLowerCase()))
      return 'Essa senha é fácil de adivinhar. Escolha outra.';
    return '';
  }

  const reauth = pass => { const u = auth().currentUser; return u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, pass)); };

  async function changePassword(newPass, currentPass){
    if(currentPass) await reauth(currentPass);
    const u = auth().currentUser;
    await u.updatePassword(newPass);
    const ref = db().collection('members').doc(u.uid), d = await ref.get();
    if(d.exists && d.data().mustChange) await ref.update({mustChange:false});
  }
  // O email só muda depois que a pessoa abre o link enviado para o endereço novo.
  async function changeEmail(newEmail, currentPass){
    await reauth(currentPass);
    await auth().currentUser.verifyBeforeUpdateEmail(normEmail(newEmail));
  }
  const sendReset = email => auth().sendPasswordResetEmail(normEmail(email));

  // ── Primeiro acesso: criar conta → confirmar email → usar o convite ──
  // Também serve para quem parou no meio: com o mesmo email e senha, continua de onde estava.
  // O nome escolhido e o convite ficam no perfil da própria conta. Assim, quem confirmou
  // o email e fechou a página termina o cadastro só fazendo login. As regras do banco
  // continuam conferindo o convite, então mexer nisso não dá acesso a ninguém.
  function pending(){
    const m = /^convite:([A-Za-z0-9]{20}):([a-z0-9._-]{1,40})$/.exec(auth().currentUser?.displayName || '');
    return m && {code:m[1], user:m[2]};
  }
  async function finishPending(){
    const p = pending();
    if(!p || !(await emailConfirmed())) return null;
    try{ return await claim(p.code, p.user); }
    catch(e){ if(e.code === 'pf/claimed') return null; throw e; }
  }
  const setPending = (code, user)=>auth().currentUser.updateProfile({displayName:'convite:' + code + ':' + user});

  async function signUp(email, pass){
    email = normEmail(email);
    await auth().setPersistence(P().SESSION);
    try{ await auth().createUserWithEmailAndPassword(email, pass); }
    catch(e){
      if(e.code !== 'auth/email-already-in-use') throw e;
      try{ await auth().signInWithEmailAndPassword(email, pass); }
      catch(x){ throw retryable(x) ? x : err('pf/email-taken'); }
    }
    if(!auth().currentUser.emailVerified) await sendVerification();
  }
  const sendVerification = ()=>auth().currentUser.sendEmailVerification();
  async function emailConfirmed(){
    const u = auth().currentUser;
    if(!u) return false;
    await u.reload();
    if(!auth().currentUser.emailVerified) return false;
    await auth().currentUser.getIdToken(true);  // o banco só enxerga a confirmação no token novo
    return true;
  }
  async function claim(code, user){
    const u = auth().currentUser, b = db().batch();
    b.set(db().collection('members').doc(u.uid), {user, email:u.email, admin:false, active:true, mustChange:false, createdAt:Date.now(), invite:code});
    b.set(db().collection('claims').doc(user), {uid:u.uid});
    try{ await b.commit(); }
    catch(e){ throw e.code === 'permission-denied' ? err('pf/claimed') : e; }
    return member();
  }
  async function readInvite(code){
    if(!/^[A-Za-z0-9]{20}$/.test(code)) return null;
    const d = await db().collection('invites').doc(code).get();
    return d.exists && d.data().expires > Date.now() ? d.data() : null;
  }

  // ── Admin ──
  async function createInvite(users){  // {usuário: nome}
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789A';
    const code = [...crypto.getRandomValues(new Uint8Array(20))].map(b=>abc[b % 32]).join('');
    await db().collection('invites').doc(code).set({users, expires:Date.now() + INVITE_DAYS*86400000});
    return code;
  }
  const memberDocs = user => db().collection('members').where('user','==',user).get();
  const claimRef = user => db().collection('claims').doc(user);
  const hasAccess = async user => !(await memberDocs(user)).empty;
  // Corta o acesso atual e devolve um link só desta pessoa.
  async function newLink(user, name){
    if(user === OWNER) throw err('pf/owner', 'A conta do dono não usa link.');
    const snap = await memberDocs(user), b = db().batch();
    snap.docs.forEach(d=>b.delete(d.ref));
    b.delete(claimRef(user));
    await b.commit();
    return createInvite({[user]:name});
  }
  async function setAccess(user, admin, active){
    const snap = await memberDocs(user), b = db().batch();
    // quem vira admin precisa criar uma senha de admin
    snap.docs.forEach(d=>b.update(d.ref, {admin:!!admin, active:!!active, mustChange:d.data().mustChange || (!!admin && !d.data().admin)}));
    if(snap.empty && !active) b.set(claimRef(user), {uid:'bloqueado'});  // não deixa usar um convite antigo
    await b.commit();
  }
  async function revoke(user){
    const snap = await memberDocs(user), b = db().batch();
    snap.docs.forEach(d=>b.delete(d.ref));
    b.set(claimRef(user), {uid:'bloqueado'});
    await b.commit();
  }

  return {OWNER, validEmail, validUser, normEmail, login, loginMessage, member, ready, passwordProblem, changePassword, changeEmail, sendReset,
          signUp, setPending, sendVerification, emailConfirmed, claim, readInvite, createInvite, hasAccess, newLink, setAccess, revoke};
})();
