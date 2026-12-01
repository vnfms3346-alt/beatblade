(function (root) {
  'use strict';
  const apiKey = 'AIzaSyDbzj5px_RwGXpDnJMGA8nA3TwZxKSioVE';
  // 자동 검사에서만 루프백 서버를 쓸 수 있습니다.
  const mock = location.hostname === '127.0.0.1' && new URLSearchParams(location.search).has('가짜Firebase');
  const auth = mock ? location.origin + '/firebase/auth' : 'https://identitytoolkit.googleapis.com/v1';
  const token = mock ? location.origin + '/firebase/token' : 'https://securetoken.googleapis.com/v1/token';
  const database = mock ? location.origin + '/firebase/db' : 'https://beatblade-9b402-default-rtdb.asia-southeast1.firebasedatabase.app';
  class RequestError extends Error {
    constructor(code, status) {
      super(code);
      this.status = status;
    }
  }
  async function request(url, options) {
    const response = await fetch(url, {
      ...options, credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store', signal:AbortSignal.timeout(12000)
    });
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw new RequestError(body?.error?.message || body?.error || 'HTTP ' + response.status,response.status);
    return body;
  }
  const json = (method, data) => ({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const withKey = url => url + '?key=' + apiKey;
  function accountPath(session, path = '') {
    return database + '/novels/' + encodeURIComponent(session.uid) + (path ? '/' + path : '') +
      '.json?auth=' + encodeURIComponent(session.idToken);
  }
  async function authenticate(action, email, password) {
    const payload = action === 'sendOobCode' ? {requestType:'PASSWORD_RESET',email} : {email,password,returnSecureToken:true};
    const row = await request(withKey(auth + '/accounts:' + action),json('POST',payload));
    if (action === 'sendOobCode') return;
    return {uid:row.localId,email:row.email,idToken:row.idToken,refreshToken:row.refreshToken,
      expires:Date.now() + Number(row.expiresIn)*1000};
  }
  async function refresh(session) {
    const row = await request(withKey(token),{method:'POST',
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'refresh_token',refresh_token:session.refreshToken})});
    if (row.user_id !== session.uid) throw new RequestError('INVALID_REFRESH_TOKEN',401);
    return {...session,idToken:row.id_token,refreshToken:row.refresh_token,
      expires:Date.now() + Number(row.expires_in)*1000};
  }
  const read = (session, path) => request(accountPath(session,path));
  const patch = (session, data) => request(accountPath(session) + '&print=silent',json('PATCH',data));
  function stream(session, changed, expired) {
    const source = new EventSource(accountPath(session,'head'));
    source.addEventListener('put',changed);
    source.addEventListener('patch',changed);
    source.addEventListener('auth_revoked',expired);
    source.addEventListener('cancel',() => source.close());
    // 연결 오류가 계속되는 환경은 30초 확인으로 돌아갑니다.
    source.onerror = () => source.close();
    return source;
  }
  function message(error) {
    const code = String(error.message).split(' : ')[0];
    const labels = {
      EMAIL_EXISTS:'이미 가입된 이메일이에요. 로그인해 주세요.',
      INVALID_EMAIL:'이메일 주소를 확인해 주세요.',
      INVALID_LOGIN_CREDENTIALS:'이메일이나 비밀번호를 확인해 주세요.',
      INVALID_PASSWORD:'이메일이나 비밀번호를 확인해 주세요.',
      EMAIL_NOT_FOUND:'이메일이나 비밀번호를 확인해 주세요.',
      WEAK_PASSWORD:'비밀번호는 6자 이상으로 정해 주세요.',
      USER_DISABLED:'사용할 수 없는 계정이에요.',
      TOO_MANY_ATTEMPTS_TRY_LATER:'요청이 많아요. 잠시 뒤에 다시 시도해 주세요.',
      OPERATION_NOT_ALLOWED:'이메일 가입 또는 로그인이 아직 열리지 않았어요.'
    };
    return labels[code] || (error instanceof TypeError || ['TimeoutError','AbortError'].includes(error.name) ?
      '서버에 연결하지 못했어요. 연결되면 다시 시도해요.' :
      [401,403].includes(error.status) ? '원고에 접근할 수 없어요. Firebase 연동 규칙과 로그인 상태를 확인해 주세요.' :
      error.status ? '연동 서버 요청에 실패했어요. 잠시 뒤에 다시 시도해 주세요.' : error.message);
  }
  root.NovelCloudREST = {authenticate,refresh,read,patch,stream,message};
})(globalThis);
