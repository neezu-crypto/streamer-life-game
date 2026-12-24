import { initializeApp } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js";
import { getDatabase, ref, get, set, onValue, onDisconnect, serverTimestamp, query, orderByChild, equalTo } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-database.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-functions.js";
import { createSeriesLogin } from './series-login.js?v=20261223-kit9';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-app-check.js";
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithPopup, signInWithCustomToken, linkWithPopup, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

//  이 생태계 다른 프로젝트들과 동일한 Firebase 프로젝트(soop-stock-market)를 공유한다
//  - stocks 노드(스트리머 이름 검색)를 새 프로젝트 설정 없이 바로 읽기 위함.
const firebaseConfig = {
  apiKey: "AIzaSyAZcjQPHphENs-Bb7IfdL2qTtOMhJrRP54",
  authDomain: "soop-stock-market.firebaseapp.com",
  databaseURL: "https://soop-stock-market-default-rtdb.firebaseio.com",
  projectId: "soop-stock-market",
  storageBucket: "soop-stock-market.firebasestorage.app",
  messagingSenderId: "997788925900",
  appId: "1:997788925900:web:b58db2970489bf18a3a769"
};
// 메인만 보기(점검 중)에는 게이트가 풀어 줄 때까지 Firebase를 시작하지 않는다(DB·서버 호출 0건, 2026-11-27).
if (window.__seriesAppReady) await window.__seriesAppReady;
const app = initializeApp(firebaseConfig);
//  인생게임 전용 쓰기 callable은 서버가 App Check를 강제한다(2026-11-14).
try {
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider('6Ld0AfAtAAAAABcCio4_5AoiCdrjfM7_4riWiYXR'), isTokenAutoRefreshEnabled: true });
} catch (error) { console.warn('App Check 초기화 실패', error); }
// 게임 진행 데이터는 전용 인스턴스에, 계정·인증·공통 목록은 기본 인스턴스에 둔다.
const sharedDb = getDatabase(app);
const db = getDatabase(app, 'https://streamer-life-game-rtdb.firebaseio.com');
const auth = getAuth(app);
const functions = getFunctions(app, 'us-central1');

// devbar 게임 링크를 RTDB(devbarLinks, admin-center에서 관리)에서 가져와 하드코딩된
//  링크를 대체한다 - 다른 배경/배팅/주식/배경시장 페이지들과 동일한 패턴(08번 마이그레이션).
//  노드가 비어있거나 조회 실패 시 기존 하드코딩된 data-game-id 링크를 그대로 둔다
//  (devbar가 통째로 사라지는 사고 방지) - "방송국" 링크는 devbarLinks 대상이 아니라
// 항상 하드코딩 그대로 유지된다.
(async function () {
  const SELF_GAME_ID = 'lifeGame';
  try {
    const snap = await get(ref(sharedDb, 'devbarLinks'));
    const data = snap.val();
    if (!data) return;
    const links = Object.keys(data)
      .filter((id) => id !== SELF_GAME_ID && data[id] && data[id].url)
      .map((id) => Object.assign({ id }, data[id]))
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    if (!links.length) return;
    const track = document.getElementById('devbarTrack');
    if (!track) return;
    track.querySelectorAll('a[data-game-id]').forEach((el) => el.remove());
    links.forEach((link) => {
      const a = document.createElement('a');
      a.className = 'dev-game-link';
      a.dataset.gameId = link.id;
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = link.label;
      track.appendChild(a);
    });
    window.dispatchEvent(new Event('resize')); // 마퀴 재계산 트리거
  } catch (e) {
    console.error('devbar 링크 갱신 실패(기존 링크 유지):', e);
  }
})();

// ------------------------------------------------------------
// 브라우저 판정(2026-12-21 전환) - 혼자 하는 판은 서버를 부르지 않고 이 브라우저에서
// 판정한다(engine/life-session.js, 원본은 비공개 functions/). 진행 상황은 이 기기의
// localStorage에만 저장한다. 서버는 갤러리 공유·주식 매도/판 종료 때만 부르고,
// 받은 기록(시드+행동)을 처음부터 다시 계산해 맞을 때만 공용 값에 반영한다.
// 멀티플레이 판은 참가자 동기화가 필요해 기존 서버 판정(legacy*)을 그대로 쓴다.
// ------------------------------------------------------------
const legacyStartPlaythroughFn = httpsCallable(functions, 'startPlaythrough');
const legacyResumePlaythroughFn = httpsCallable(functions, 'resumePlaythrough');
const legacySubmitChoiceFn = httpsCallable(functions, 'submitChoice');
const legacySellStockFn = httpsCallable(functions, 'sellStock');
const legacySellPropertyFn = httpsCallable(functions, 'sellLifeGameInvestmentProperty');
const legacySellInterestFn = httpsCallable(functions, 'sellLifeGameInterestInvestment');
const legacyCraftDiyItemFn = httpsCallable(functions, 'craftDiyItem');
const legacySellDiyItemFn = httpsCallable(functions, 'sellDiyItem');
const legacyRollDiceFn = httpsCallable(functions, 'rollDice');
const legacyShareToGalleryFn = httpsCallable(functions, 'shareToGallery');
const reportStolenVehicleFn = httpsCallable(functions, 'reportStolenVehicle');
const reportLifeGamePlaythroughFn = httpsCallable(functions, 'reportLifeGamePlaythrough');
const reportLifeGameStockMovesFn = httpsCallable(functions, 'reportLifeGameStockMoves');

const LIFE_ENGINE_VERSION = '20261221a';
const STOCK_STATIC_BASE = 'https://storage.googleapis.com/soop-stock-market-fanpage-public/stock-market/v1/';
const LOCAL_PLAY_KEY_PREFIX = 'slgLocalPlay:';
const LOCAL_PLAYER_MARK_PREFIX = 'slgPlayerMarked:';
let lifeSessionModulePromise = null;
let localGame = null; // { session, uid }

function loadLifeSessionModule() {
  if (!lifeSessionModulePromise) {
    lifeSessionModulePromise = import('./engine/life-session.js?v=' + LIFE_ENGINE_VERSION)
      .then((m) => m.default)
      .catch((e) => { lifeSessionModulePromise = null; throw e; });
  }
  return lifeSessionModulePromise;
}
function localPlayKey(uid) { return LOCAL_PLAY_KEY_PREFIX + uid; }
function readLocalSnapshot(uid) {
  try { return JSON.parse(localStorage.getItem(localPlayKey(uid)) || 'null'); } catch (e) { return null; }
}
function saveLocalGame() {
  if (!localGame) return;
  const snap = localGame.session.snapshot();
  const play = localGame.session.getPlay();
  const value = Object.assign(snap, {
    summary: play ? { streamerName: play.streamerName, stageIndex: play.stageIndex, completed: !!play.completed, galleryEntryId: play.galleryEntryId || null } : null,
    reportedStocks: localGame.reportedStocks || []
  });
  try {
    localStorage.setItem(localPlayKey(localGame.uid), JSON.stringify(value));
  } catch (e) {
    console.error('진행 저장 실패(브라우저 저장 공간):', e);
    showToast('⚠️ 이 브라우저에 진행 상황을 저장하지 못했어요');
  }
}
function newSeed() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}
// 공용 값 스냅샷 - 판 시작 때 한 번 읽어 판 내내 쓴다(서버 재계산도 같은 값을 쓴다).
// 공개 정적 파일(2026-12-21) - 갤러리 최근 30건·역대 기록·후기·세계관·플레이한 유저 수를
// 서버 생성기(lifeStaticPublisher.js)가 만든 파일 하나로 받는다. 파일이 없으면 RTDB로 돌아간다.
const LIFE_STATIC_BASE = 'https://storage.googleapis.com/soop-stock-market-fanpage-public/life-game/v1/';
let lifeMetaPromise = null;
let lifeMetaAt = 0;
let lifeMetaLeaderboard = null;
function fetchLifeMeta(force) {
  if (!force && lifeMetaPromise && Date.now() - lifeMetaAt < 30000) return lifeMetaPromise;
  lifeMetaAt = Date.now();
  lifeMetaPromise = fetch(LIFE_STATIC_BASE + 'meta.json?t=' + Math.floor(Date.now() / 30000))
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => (m && m.v === 1 ? m : null))
    .catch(() => null);
  return lifeMetaPromise;
}
async function fetchLifeGalleryFile(entryId) {
  try {
    const r = await fetch(LIFE_STATIC_BASE + 'gallery/' + encodeURIComponent(entryId) + '.json');
    return r.ok ? await r.json() : null;
  } catch (e) {
    return null;
  }
}

async function loadLifeWorld() {
  const meta = await fetchLifeMeta();
  if (meta && meta.world) {
    return Object.assign({}, meta.world, { streamerNames: (allStocks || []).map((s) => s.name).filter(Boolean) });
  }
  const pick = async (path) => {
    try { const snap = await get(ref(db, path)); return snap.val(); } catch (e) { return null; }
  };
  const [worldStateRaw, occupationGauge, stockInvestorCount, prankSetters] = await Promise.all([
    pick('lifeGame/worldState'), pick('lifeGame/occupationGauge'), pick('lifeGame/stockInvestorCount'), pick('lifeGame/recentPrankSetters')
  ]);
  const worldState = {};
  Object.keys(worldStateRaw || {}).forEach((k) => {
    if (worldStateRaw[k] && typeof worldStateRaw[k].rate === 'number') worldState[k] = { rate: worldStateRaw[k].rate };
  });
  return {
    worldState,
    occupationGauge: occupationGauge || {},
    stockInvestorCount: typeof stockInvestorCount === 'number' ? stockInvestorCount : 0,
    prankSetters: Array.isArray(prankSetters) ? prankSetters : [],
    streamerNames: (allStocks || []).map((s) => s.name).filter(Boolean)
  };
}
async function fetchStockQuote(stockId) {
  const res = await fetch(STOCK_STATIC_BASE + 'spark/' + encodeURIComponent(stockId) + '.json?m=' + Math.floor(Date.now() / 30000));
  if (!res.ok) throw Object.assign(new Error('존재하지 않는 종목입니다.'), { code: 'invalid-argument' });
  const val = await res.json();
  return { price: Number(val.price), frozen: !!val.frozenAt };
}
// 플레이한 유저 수 - 이 기기에서 처음 판을 시작할 때 한 번만 쓴다(서버 트리거가 센다).
function markLifeGamePlayer(uid) {
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  const markKey = LOCAL_PLAYER_MARK_PREFIX + uid;
  if (localStorage.getItem(markKey) === today) return;
  set(ref(db, 'lifeGame/players/' + uid), { d: Number(today) })
    .then(() => { try { localStorage.setItem(markKey, today); } catch (e) {} })
    .catch((e) => console.warn('플레이 기록 실패:', e && e.code));
}
function lifeSessionActionAt() {
  // 행동 시각은 단조 증가해야 재계산이 같다.
  const last = localGame && localGame.lastAt ? localGame.lastAt : 0;
  const at = Math.max(Date.now(), last + 1);
  if (localGame) localGame.lastAt = at;
  return at;
}
async function runLocal(name, args) {
  if (!localGame) throw Object.assign(new Error('진행 중인 인생을 찾을 수 없습니다.'), { code: 'not-found' });
  const data = await localGame.session[name](Object.assign({ at: lifeSessionActionAt() }, args || {}));
  saveLocalGame();
  return { data };
}
// 주식 연동 보고 - 매도하거나 판이 끝날 때 그 판의 기록을 보내면 서버가 다시 계산해
// 산 종목의 판 안 변동(상한 ±20%)만 실제 주가에 반영한다. 실패해도 게임은 계속된다.
function reportLocalStockMoves(stockIds) {
  if (!localGame || !stockIds.length) return;
  const reported = localGame.reportedStocks || (localGame.reportedStocks = []);
  const fresh = stockIds.filter((id) => !reported.includes(id));
  if (!fresh.length) return;
  fresh.forEach((id) => reported.push(id));
  saveLocalGame();
  reportLifeGameStockMovesFn({ snapshot: localGame.session.snapshot(), stockIds: fresh })
    .catch((e) => console.warn('주가 연동 보고 실패:', e && (e.code || e.message)));
}
function stocksMovedIn(session) {
  const ids = new Set();
  session.getEffects().forEach((e) => { if (e.type === 'stockBuy') ids.add(e.stockId); });
  return Array.from(ids);
}
function afterLocalOutcome(data) {
  if (data && data.completed && localGame) {
    reportLocalStockMoves(stocksMovedIn(localGame.session));
    // 로그인한 이용자는 끝난 판을 서버에 한 번 저장해 도감·통계에 반영한다(공유는 따로).
    if (currentUser && !currentUser.isAnonymous) {
      reportLifeGamePlaythroughFn({ snapshot: localGame.session.snapshot(), share: false })
        .catch((e) => console.warn('기록 저장 실패:', e && (e.code || e.message)));
    }
  }
  return data;
}

const startPlaythroughFn = async (data) => {
  if (data && data.multiplayerEnabled) {
    localGame = null;
    return legacyStartPlaythroughFn(data);
  }
  const uid = currentUser && currentUser.uid;
  if (!uid) throw Object.assign(new Error('로그인 정보를 확인하는 중이에요. 잠시 후 다시 시도해 주세요.'), { code: 'unauthenticated' });
  const LifeSession = await loadLifeSessionModule();
  const world = await loadLifeWorld();
  const session = LifeSession.createSession({ seed: newSeed(), world });
  localGame = { session, uid, lastAt: 0, reportedStocks: [] };
  const res = await runLocal('start', { streamerName: data.streamerName, streamerId: data.streamerId || null, isAdmin: isAdminUser });
  markLifeGamePlayer(uid);
  return res;
};
// 차량 도난 알림 - 다른 플레이어가 훔쳐 간 기록을 판을 열 때 한 번만 받아 적용하고 지운다.
async function applyVehicleTheftInbox() {
  if (!localGame) return;
  const inboxRef = ref(db, 'lifeGame/vehicleTheftInbox/' + localGame.uid);
  try {
    const snap = await get(inboxRef);
    if (!snap.exists()) return;
    const res = await runLocal('vehicleStolen', { notice: snap.val() });
    await set(inboxRef, null);
    if (res.data && res.data.stolen) {
      renderAssets(res.data.assets);
      showToast('🚗 누군가 ' + res.data.label + '을(를) 훔쳐 갔어요');
    }
  } catch (e) {
    console.warn('도난 알림 확인 실패:', e && (e.code || e.message));
  }
}
const resumePlaythroughFn = async () => {
  if (localGame) return { data: localGame.session.resumeView(isAdminUser) };
  return legacyResumePlaythroughFn();
};
const submitChoiceFn = async (data) => {
  if (!localGame) return legacySubmitChoiceFn(data);
  const args = { choiceId: data.choiceId, isAdmin: !!(data.wantAdminHints && isAdminUser) };
  if (data.stockId) {
    const quote = await fetchStockQuote(data.stockId);
    Object.assign(args, { stockId: data.stockId, stockName: data.stockName, price: quote.price, frozen: quote.frozen });
  }
  const res = await runLocal('choose', args);
  afterLocalOutcome(res.data);
  return res;
};
const rollDiceFn = async (data) => {
  if (!localGame) return legacyRollDiceFn(data);
  const res = await runLocal('roll', { isAdmin: !!(data && data.wantAdminHints && isAdminUser) });
  afterLocalOutcome(res.data);
  return res;
};
const sellStockFn = async (data) => {
  if (!localGame) return legacySellStockFn(data);
  const res = await runLocal('sellStock', { stockId: data.stockId });
  reportLocalStockMoves([data.stockId]);
  return res;
};
const sellLifeGameInvestmentPropertyFn = (data) => (localGame ? runLocal('sellProperty', { propertyId: data.propertyId }) : legacySellPropertyFn(data));
const sellLifeGameInterestInvestmentFn = (data) => (localGame ? runLocal('sellInterest', { investmentId: data.investmentId }) : legacySellInterestFn(data));
const craftDiyItemFn = (data) => (localGame ? runLocal('craft', { productId: data.productId }) : legacyCraftDiyItemFn(data));
const sellDiyItemFn = (data) => (localGame ? runLocal('sellDiy', { assetId: data.assetId }) : legacySellDiyItemFn(data));
// 갤러리 공유 - 기록을 서버에 보내 다시 계산한 결과로만 등록된다.
const shareToGalleryFn = async () => {
  if (!localGame) return legacyShareToGalleryFn();
  const res = await reportLifeGamePlaythroughFn({ snapshot: localGame.session.snapshot(), share: true });
  const play = localGame.session.getPlay();
  if (play && res.data && res.data.galleryId) play.galleryEntryId = res.data.galleryId;
  saveLocalGame();
  return res;
};
const linkGoogleAccountFn = httpsCallable(functions, 'linkGoogleAccount');
const linkKakaoAccountFn = httpsCallable(functions, 'linkKakaoAccount');
const adminDeleteGalleryEntryFn = httpsCallable(functions, 'adminDeleteGalleryEntry');
const logLifeGameVisitFn = httpsCallable(functions, 'logLifeGameVisit');
//  requestStreamerVerification은 이 레포에 없는 함수다 - 같은 Firebase 프로젝트
// (soop-stock-market)에 이미 배포돼 있는 걸 codebase 구분 없이 이름으로 그대로
// 호출한다(16장 참고, StreamBet-Market·admin-center CLAUDE.md와 동일 원칙 -
//  "다른 앱 소스에 없다고 삭제하면 안 되는 함수" 목록에 있는 것과 반대로, 여기선
// 우리가 그 목록에 있는 함수를 갖다 쓰는 입장).
const requestStreamerVerificationFn = httpsCallable(functions, 'requestStreamerVerification');
const submitLifeGameReviewFn = httpsCallable(functions, 'submitLifeGameReview');
const deleteLifeGameReviewFn = httpsCallable(functions, 'deleteLifeGameReview');
const reportLifeGameReviewFn = httpsCallable(functions, 'reportLifeGameReview');
const adminDeleteLifeGameReviewFn = httpsCallable(functions, 'adminDeleteLifeGameReview');
const submitLifeGameSponsorRequestFn = httpsCallable(functions, 'submitLifeGameSponsorRequest');
const markLifeGameSponsorDonationCompleteFn = httpsCallable(functions, 'markLifeGameSponsorDonationComplete');
const getLifeGameSponsorRequestStatusFn = httpsCallable(functions, 'getLifeGameSponsorRequestStatus');
const adminDeletePlaythroughFn = httpsCallable(functions, 'adminDeletePlaythrough');
const getLifePublicIdFn = httpsCallable(functions, 'getLifePublicId');
const googleProvider = new GoogleAuthProvider();

let currentUser = null;
let lifePublicId = null;
function setGameSeriesEmoteRoom(roomId) {
  const value = String(roomId || 'public');
  window.__gameSeriesEmoteRoomId = value;
  window.dispatchEvent(new CustomEvent('game-series-emote-room-change', { detail: { roomId: value } }));
}
let resumeChecked = false;
let visitLogChecked = false;
// 광고 노출 제한(2026-09-07, 사용자 지시 - "이 광고는 스트리머 로그인유저이거나
// 호스트일때만 나오는 광고로 제한해줘") - 참가자 모드로 남의 게임에 잠깐
//  들어온 유저에게까지 상품 광고가 보이는 걸 막기 위함. 인증 스트리머 여부는
// 기존에 디스코드 알림용으로 이미 한 번 읽던 값을 그대로 재사용(중복 조회 방지).
let isStreamerVerifiedUser = false;
let myReviewPublicId = null;
let lifeVerifiedStatusUnsubscribe = null;
let lifeSwitchApprovalUnsubscribe = null;
let lifeObservedAuthUid = '';
let lifeSwitchHandoffInProgress = false;
//  관리자 여부(2026-08-24, 사용자 지시 - "관리자 uid로 다른 인생 갤러리에서
// 로그 삭제 가능하게" UI 연결) - adminCenter/adminUids 자체는
// database.rules.json에서 .read:false라 클라이언트가 직접 "내가 관리자인가"를
// 읽을 방법이 없다. 대신 관리자만 읽을 수 있는 다른 노드(lifeGame/galleryReports,
// 신고 열람용)를 한 번 읽어보는 방식으로 우회 확인한다 - 성공하면 관리자,
//  permission-denied면 일반 유저. 갤러리 렌더링이 이 판정보다 먼저 끝날 수 있어
// isAdminUser가 true로 바뀌면 renderGalleryList로 마지막 스냅샷을 다시 그린다.
let isAdminUser = false;
let latestGallerySnapVal = null;
let latestReviewReportsVal = {};
let adminReviewReportsUnsubscribe = null;
let adminReviewReportsWatchUid = '';
function stopAdminReviewReportsWatch() {
  if (adminReviewReportsUnsubscribe) adminReviewReportsUnsubscribe();
  adminReviewReportsUnsubscribe = null;
  adminReviewReportsWatchUid = '';
  latestReviewReportsVal = {};
  const reportsList = document.getElementById('adminReviewReportsList');
  if (reportsList) reportsList.innerHTML = '<p class="empty-msg">관리자 권한을 확인하고 있어요.</p>';
}
async function checkAdminStatus(uid) {
  try {
    await get(ref(db, 'lifeGame/galleryReports'));
    if (currentUser?.uid !== uid) return;
    isAdminUser = true;
    if (adminReviewReportsWatchUid !== uid) {
      stopAdminReviewReportsWatch();
      adminReviewReportsWatchUid = uid;
      adminReviewReportsListEl.innerHTML = '<p class="empty-msg">신고 목록을 불러오는 중...</p>';
      adminReviewReportsUnsubscribe = onValue(ref(db, 'lifeGame/reviewReports'), (snap) => {
        if (currentUser?.uid !== uid || !isAdminUser) return;
        latestReviewReportsVal = snap.val() || {};
        renderAdminReviewReports(latestReviewReportsVal, latestReviewsVal);
      }, (error) => {
        console.error('후기 신고 목록 읽기 실패:', error);
        if (currentUser?.uid === uid && isAdminUser) {
          adminReviewReportsListEl.innerHTML = '<p class="empty-msg">후기 신고 목록을 불러오지 못했어요.</p>';
        }
      });
    }
    if (latestGallerySnapVal !== null) renderGalleryList(latestGallerySnapVal);
    renderAdminAutoPlayVisibility();
    openAdminPanelBtn.classList.remove('hidden');
    subscribeGalleryRealtime();
    subscribeReviewsRealtime();
    if (latestGallerySnapVal !== null) renderAdminGalleryList(latestGallerySnapVal);
    if (Object.keys(latestReviewsVal).length) renderAdminReviewList(latestReviewsVal);
    renderAdminReviewReports(latestReviewReportsVal, latestReviewsVal);
  } catch (e) {
    if (currentUser?.uid !== uid) return;
    isAdminUser = false;
    stopAdminReviewReportsWatch();
    openAdminPanelBtn.classList.add('hidden');
    adminPanelModal.classList.add('hidden');
  }
}
async function handleLifeStreamerSwitchApproval(uid, requestId) {
  if (!requestId || lifeSwitchHandoffInProgress || currentUser?.uid !== uid) return;
  const lockKey = 'soop.streamerVerificationSwitch.' + requestId;
  try {
    const lastAttemptAt = Number(localStorage.getItem(lockKey) || 0);
    if (lastAttemptAt && Date.now() - lastAttemptAt < 20000) return;
    localStorage.setItem(lockKey, String(Date.now()));
  } catch (_) { /* Private browsing may disable localStorage. */ }
  lifeSwitchHandoffInProgress = true;
  try {
    const result = await requestStreamerVerificationFn({ checkOnly: true, switchRequestId: requestId });
    if (result.data?.action !== 'switch' || currentUser?.uid !== uid) {
      try { localStorage.removeItem(lockKey); } catch (_) {}
      return;
    }
    closeStreamerVerifyModal();
    await completeStreamerVerificationSwitch(result.data.customToken);
  } catch (error) {
    try { localStorage.removeItem(lockKey); } catch (_) {}
    lifeSwitchHandoffInProgress = false;
    console.error('승인된 스트리머 계정 자동 전환 실패:', error);
  }
}

onAuthStateChanged(auth, (user) => {
  if (lifeVerifiedStatusUnsubscribe) { lifeVerifiedStatusUnsubscribe(); lifeVerifiedStatusUnsubscribe = null; }
  if (lifeSwitchApprovalUnsubscribe) { lifeSwitchApprovalUnsubscribe(); lifeSwitchApprovalUnsubscribe = null; }
  if ((user?.uid || '') !== lifeObservedAuthUid) {
    stopAdminReviewReportsWatch();
    isAdminUser = false;
    document.getElementById('openAdminPanelBtn')?.classList.add('hidden');
    document.getElementById('adminPanelModal')?.classList.add('hidden');
    lifeObservedAuthUid = user?.uid || '';
    resumeChecked = false;
    visitLogChecked = false;
    lifeSwitchHandoffInProgress = false;
  }
  currentUser = user;
  isStreamerVerifiedUser = false;
  if (!user) {
    lifePublicId = null;
    signInAnonymously(auth).catch((e) => console.error('익명 로그인 실패:', e));
    return;
  }
  //  공개 세션/투표 구독에는 UID 대신 서버가 발급한 해시 ID를 사용한다.
  getLifePublicIdFn().then((result) => {
    lifePublicId = result.data && result.data.publicId;
    attachMultiplayerHostListeners();
    renderMultiplayerSessionList();
  }).catch((e) => console.error('공개 사용자 ID 발급 실패:', e));
  checkAdminStatus(user.uid);
  openSponsorAfterSignIn();
  get(ref(sharedDb, 'users/' + user.uid + '/publicIds/lifeGameReview')).then((snap) => {
    myReviewPublicId = snap.val() || null;
  }).catch(() => {});
  // 계정당 저장 슬롯 1개 - 로그인(익명 포함)이 확정되면 저장된 판이 있는지 한 번만
  //  확인한다. 검색 화면을 먼저 보여줬다가 뒤늦게 "이어하기"로 바꾸면 화면이
  // 깜빡여서, 확인이 끝나기 전까진 검색/이어하기 둘 다 숨겨둔다(아래 checkResume).
  if (!resumeChecked) {
    resumeChecked = true;
    checkResume(user.uid);
  }
  // 접속 기록(lifeGame/presence·presence/lifeGame)은 2026-12-21에 없앴다. 동접수 대신
  // 플레이한 유저 수를 보여 주며, 판을 시작할 때 lifeGame/players/{uid}에 한 번만 쓴다.
  // 본인 전용 인증 플래그와 계정 전환 승인 신호를 구독한다. 관리자 승인 직후
  // 이 페이지의 권한과 대기 UI를 다시 불러오기 없이 갱신한다.
  let hasInitialVerifiedValue = false;
  let previousVerifiedValue = false;
  lifeVerifiedStatusUnsubscribe = onValue(ref(sharedDb, 'users/' + user.uid + '/streamerVerified'), (snap) => {
    if (currentUser?.uid !== user.uid) return;
    const verified = snap.val() === true;
    isStreamerVerifiedUser = verified;
    if (verified && !visitLogChecked) {
      visitLogChecked = true;
      logLifeGameVisitFn().catch((e) => console.error('접속 로그 실패:', e));
    }
    if (hasInitialVerifiedValue && !previousVerifiedValue && verified) {
      streamerVerifyPendingText.textContent = '✅ 관리자가 승인했어요. 스트리머 인증이 새로고침 없이 적용됐습니다.';
      streamerVerifyNoteInstructions.classList.add('hidden');
      streamerVerifyRenewCodeBtn.classList.add('hidden');
      showToast('스트리머 인증이 승인됐어요.');
      document.dispatchEvent(new CustomEvent('life-streamer-verification-approved'));
    }
    previousVerifiedValue = verified;
    hasInitialVerifiedValue = true;
  }, (e) => console.error('인증 스트리머 상태 구독 실패:', e));

  lifeSwitchApprovalUnsubscribe = onValue(ref(sharedDb, 'users/' + user.uid + '/streamerVerificationSwitchApproval'), (snap) => {
    if (currentUser?.uid !== user.uid) return;
    const requestId = snap.val() && snap.val().requestId;
    if (requestId) handleLifeStreamerSwitchApproval(user.uid, String(requestId));
  }, (e) => console.error('스트리머 계정 전환 승인 신호 구독 실패:', e));
});

// ------------------------------------------------------------
// 로그인 연동(16장, 2026-08-22) - soop-stock-market이 이미 구현해둔 구글/카카오
// "익명 계정 승격" 패턴을 그대로 따른다(기획서.html sec16 참고). 새 계정을
//  만드는 게 아니라 지금 쓰던 익명 uid를 그대로 보호·승격하는 것이라, 이전에
//  쌓인 playthroughs/collection 진행도가 로그인 후에도 그대로 이어진다.
// ------------------------------------------------------------
//  Kakao SDK 스크립트가 네트워크 문제 등으로 못 불러와졌을 때 여기서 바로
//  throw하면 이 모듈(app.js) 전체가 죽어 게임 자체가 안 켜진다 - 로그인은
//  부가 기능이라 게임 플레이 자체를 막으면 안 되므로 존재 여부만 확인하고 넘어간다.
if (typeof Kakao !== 'undefined') Kakao.init('ed4f01d6903ca41d5dc0ab32b6ae143c');

// 구글 팝업이 닫힌 직후엔 COOP 정책 때문에 브라우저가 이 탭을 잠깐 "활성 탭이
// 아니다"로 오판하고, 그 상태에서 네이티브 confirm()을 부르면 크롬이 다이얼로그
// 자체를 띄우지도 않고 조용히 억제해버린다. soop-stock-market이 2026-07-10(커밋
// e6db09d)에 이미 겪고 고친 문제이자, streamer-gallery·rocket-game에서도 실제
//  재현된 문제(2026-09-04, "실제 제보가 오면 그때 교체한다"던 이 파일의 이전 계획
// 그대로 지금 교체함) — 검증된 해법대로 네이티브 confirm() 대신 이 문제 자체의
//  대상이 아닌 일반 HTML 커스텀 모달로 완전히 대체한다.
function confirmModal(message) {
  return new Promise((resolve) => {
    const modal = document.getElementById('appConfirmModal');
    const msgEl = document.getElementById('appConfirmMessage');
    const yesBtn = document.getElementById('appConfirmYesBtn');
    const noBtn = document.getElementById('appConfirmNoBtn');
    if (!modal || !msgEl || !yesBtn || !noBtn) { resolve(false); return; }
    msgEl.textContent = message;
    modal.classList.remove('hidden');
    const cleanup = (result) => {
      modal.classList.add('hidden');
      yesBtn.onclick = null;
      noBtn.onclick = null;
      resolve(result);
    };
    yesBtn.onclick = () => cleanup(true);
    noBtn.onclick = () => cleanup(false);
  });
}

async function completeAccountSwitch(customToken) {
  await signInWithCustomToken(auth, customToken);
  alert('✅ 이제 이 기기에서도 같은 계정을 이어서 쓸 수 있어요.');
  //  계정이 중간에 바뀌면 앱이 메모리에 들고 있던 상태(uid 등)가 예전 걸 그대로
  // 참조해 화면이 갱신되지 않는다 - 새로고침으로 전체 상태를 새 계정 기준으로
  // 다시 초기화한다.
  window.location.reload();
}

// 로그인 창은 시리즈 공통 부품(series-kit login-modal, 2026-11-28): Google·카카오·스트리머 인증 3종,
// 이미 보호된 다른 계정이면 창 안에서 확인 후 전환·새로고침. 같은 계정 연결·인증 뒤에는 도감만 다시 그린다.
const seriesLogin = createSeriesLogin({
  auth, functions, source: 'life-game',
  title: '계정 보호하기',
  intro: '로그인하면 이 계정의 도감·진행도가 안전하게 보호돼요. 스트리머 인증은 로그인 없이도 신청할 수 있어요.',
  reloadAfterSwitch: true,
  onChange: () => refreshCollectionView(),
});
window.openSeriesLogin = (options) => seriesLogin.open(options || {});
window.loginWithGoogle = () => seriesLogin.open();
window.loginWithKakao = () => seriesLogin.open();

// ------------------------------------------------------------
// 스트리머 인증(구글·카카오를 꺼리는 유저를 위한 대체 계정 보호 경로) -
// requestStreamerVerification은 신청/재확인을 겸하는 단일 엔드포인트라,
//  "신청하기"와 "승인됐는지 확인하기" 버튼 둘 다 같은 함수를 그대로 호출한다.
// ------------------------------------------------------------
const streamerVerifyModal = document.getElementById('streamerVerifyModal');
const streamerVerifyForm = document.getElementById('streamerVerifyForm');
const streamerVerifyPending = document.getElementById('streamerVerifyPending');
const streamerVerifyLoading = document.getElementById('streamerVerifyLoading');
const streamerVerifyPendingText = document.getElementById('streamerVerifyPendingText');
const streamerVerifyNicknameInput = document.getElementById('streamerVerifyNickname');
const streamerVerifySoopIdInput = document.getElementById('streamerVerifySoopId');
const streamerVerifyNoteInstructions = document.getElementById('streamerVerifyNoteInstructions');
const streamerVerifyNoteCodeBtn = document.getElementById('streamerVerifyNoteCodeBtn');
const streamerVerifyNoteStatus = document.getElementById('streamerVerifyNoteStatus');
const streamerVerifyRenewCodeBtn = document.getElementById('streamerVerifyRenewCodeBtn');

// 스트리머 인증 신청은 공통 로그인 창의 스트리머 화면으로 한다. 아래 기존 창은 후기 작성 중
// "스트리머로 홍보 신청"을 했을 때 접수 결과(쪽지 코드)를 보여 주는 용도로만 남긴다.
window.openStreamerVerifyModal = () => seriesLogin.open({ streamer: true });
window.openLegacyStreamerVerifyModal = function () {
  streamerVerifyForm.classList.remove('hidden');
  streamerVerifyPending.classList.add('hidden');
  streamerVerifyLoading.classList.add('hidden');
  streamerVerifyNicknameInput.value = '';
  streamerVerifySoopIdInput.value = '';
  streamerVerifyModal.classList.remove('hidden');
};
window.closeStreamerVerifyModal = function () {
  streamerVerifyModal.classList.add('hidden');
};
document.getElementById('closeStreamerVerifyBtn').addEventListener('click', closeStreamerVerifyModal);

function showStreamerVerifyPending(nickname, isSwitch, verificationCode, verificationCodeExpiresAt, noteEligible) {
  streamerVerifyForm.classList.add('hidden');
  streamerVerifyLoading.classList.add('hidden');
  streamerVerifyPending.classList.remove('hidden');
  const canSendNote = noteEligible === true || (!isSwitch && noteEligible !== false);
  streamerVerifyNoteInstructions.classList.toggle('hidden', !canSendNote);
  streamerVerifyNoteStatus.textContent = '';
  const codeExpired = Number(verificationCodeExpiresAt) > 0 && Number(verificationCodeExpiresAt) <= Date.now();
  const visibleCode = codeExpired ? '' : (verificationCode || '');
  streamerVerifyNoteCodeBtn.textContent = visibleCode;
  streamerVerifyNoteCodeBtn.disabled = !visibleCode;
  streamerVerifyRenewCodeBtn.classList.toggle('hidden', !canSendNote);
  if (canSendNote && !visibleCode) {
    streamerVerifyNoteStatus.textContent = codeExpired
      ? '코드가 만료됐어요. 새 인증 코드를 발급한 뒤 그 코드로 쪽지를 보내주세요.'
      : '현재 표시 중인 코드가 없어요. 새 인증 코드를 발급해주세요.';
  }
  streamerVerifyNoteCodeBtn.onclick = async function () {
    try {
      await navigator.clipboard.writeText(visibleCode);
      streamerVerifyNoteStatus.textContent = '인증 코드를 복사했어요. 쪽지 본문에 붙여넣어 보내주세요.';
    } catch (error) {
      streamerVerifyNoteStatus.textContent = '코드를 선택해 직접 복사해주세요.';
    }
  };
  streamerVerifyPendingText.textContent = isSwitch
    ? (canSendNote
      ? '“' + nickname + '” 계정 전환 신청이 접수됐어요. 아래 6자리 코드를 SOOP 쪽지로 보내주세요.'
      : '"' + nickname + '" 계정 전환 신청이 관리자에게 전달됐어요. 기존 인증 정보가 자동 쪽지 확인 조건을 충족하지 않아 관리자가 수동 검수합니다.')
    : verificationCode
      ? '“' + nickname + '” 인증 신청이 접수됐어요. 아래 코드를 SOOP 쪽지로 보내면 자동으로 승인합니다.'
      : '"' + nickname + '" 인증 신청이 관리자에게 전달됐어요. 확인 후 승인해드려요.';
}

function showStreamerVerifyLoading() {
  streamerVerifyForm.classList.add('hidden');
  streamerVerifyPending.classList.add('hidden');
  streamerVerifyLoading.textContent = '⏳ 인증 신청 정보를 확인하고 있어요. 쪽지 안내를 준비 중입니다.';
  streamerVerifyLoading.classList.remove('hidden');
  streamerVerifyModal.classList.remove('hidden');
}

async function submitOrCheckStreamerVerification(data) {
  try {
    const previousCode = streamerVerifyNoteCodeBtn.textContent.trim();
    const result = await requestStreamerVerificationFn(data);
    const { action, nickname, isSwitch, customToken, verificationCode } = result.data;
    if (action === 'switch') {
      closeStreamerVerifyModal();
      await completeAccountSwitch(customToken);
    } else if (action === 'already-verified') {
      closeStreamerVerifyModal();
      alert('✅ 이미 스트리머 인증이 완료된 계정이에요.');
      refreshCollectionView();
    } else if (action === 'auto-approved') {
      closeStreamerVerifyModal();
      alert('✅ 방송 다시보기 검수 기록이 확인되어 스트리머 인증이 자동 완료됐어요.');
      refreshCollectionView();
    } else {
      const effectiveCode = verificationCode || (data.checkOnly ? previousCode : '');
      showStreamerVerifyPending(nickname, isSwitch, effectiveCode, result.data.verificationCodeExpiresAt, result.data.noteEligible);
      if (data.checkOnly && !data.nickname) alert('아직 관리자 확인 전이에요. 잠시 후 다시 확인해주세요.');
    }
  } catch (e) {
    alert('스트리머 인증 처리 중 오류가 발생했습니다: ' + (e.message || e));
  }
}

document.getElementById('submitStreamerVerifyBtn').addEventListener('click', () => {
  const nickname = streamerVerifyNicknameInput.value.trim();
  if (!nickname) return alert('닉네임을 입력해주세요.');
  const soopId = streamerVerifySoopIdInput.value.trim();
  if (!/^[a-z0-9]{2,20}$/.test(soopId)) return alert('SOOP 아이디는 영문 소문자/숫자 2~20자로 입력해주세요.');
  //  source(2026-08-22, 사용자 확정) - 관리자 디스코드 알림에서 어느 앱에서 온
  //  신청인지 구분하기 위한 필드. 값을 안 보내면 서버가 기본값 'stock-market'로
  // 처리하므로(하위 호환), 이 게임에서 보낼 땐 반드시 명시한다.
  submitOrCheckStreamerVerification({ nickname, soopId, source: 'life-game' });
});
document.getElementById('checkStreamerVerifyBtn').addEventListener('click', () => {
  submitOrCheckStreamerVerification({ source: 'life-game', checkOnly: true });
});
streamerVerifyRenewCodeBtn.addEventListener('click', () => {
  submitOrCheckStreamerVerification({ source: 'life-game' });
});

// ------------------------------------------------------------
//  해금 도감(16장) - 엔딩 16종(ENDINGS 11종 + 즉사 엔딩 5종)을 그리드로 나열.
// functions/game-data.js의 ENDINGS·build*Ending()과 반드시 같은 id·title을
// 유지해야 한다(서버는 이 목록을 클라이언트에 따로 안 내려주므로 수동 동기화).
//  ------------------------------------------------------------
const ENDINGS_META = [
  { id: 'all-in-success', title: '올인 성공형', icon: '💎' },
  { id: 'all-in-failure', title: '올인 실패형', icon: '💸' },
  { id: 'burnout', title: '번아웃형', icon: '🔥' },
  { id: 'stable', title: '안정형', icon: '🏡' },
  { id: 'relationship-first', title: '관계 중심형', icon: '💞' },
  { id: 'recluse', title: '은둔형', icon: '🌙' },
  { id: 'full-family-legacy', title: '대를 이은 가족형', icon: '👨‍👩‍👧‍👦' },
  { id: 'living-with-illness', title: '평생을 안고 살아온 삶형', icon: '🏥' },
  { id: 'rising-after-the-fall', title: '다시 일어난 삶형', icon: '🌱' },
  { id: 'solitary-path', title: '홀로 걸어온 길형', icon: '🚶' },
  { id: 'enduring-companion', title: '오랜 동행형', icon: '🤝' },
  { id: 'collapse', title: '쓰러진 삶', icon: '💥' },
  { id: 'bankruptcy', title: '파산한 삶', icon: '📉' },
  { id: 'obscurity', title: '완전히 잊힌 삶', icon: '🌫️' },
  { id: 'despair', title: '완전히 지쳐버린 삶', icon: '😞' },
  { id: 'isolation', title: '완전히 홀로 남은 삶', icon: '🕸️' }
];

//  트리거 루트 목록(14장) - functions/game-data.js의 startsRoute와 반드시 같은
//  id·label을 유지해야 한다(서버는 이 목록을 클라이언트에 따로 안 내려주므로
// 수동 동기화). 학생 리더십 루트(2026-08-23)까지 추가됨 - 앞으로 새 루트가
// 추가되면 여기에도 그대로 이어 붙이면 된다.
const ROUTES_META = [
  { id: 'entertainment-industry', title: '🎤 연예계 연습생', icon: '🎤' },
  { id: 'actor', title: '🎭 배우', icon: '🎭' },
  { id: 'artist', title: '🎨 예술가', icon: '🎨' },
  { id: 'sports-elite', title: '⚽ 축구', icon: '⚽' },
  { id: 'soccer-manager', title: '🧢 축구 감독', icon: '🧢' },
  { id: 'study-abroad-usa', title: '🇺🇸 조기유학(미국)', icon: '🇺🇸' },
  { id: 'us-settled-life', title: '🇺🇸 미국 정착', icon: '🇺🇸' },
  { id: 'pro-gamer', title: '🎮 프로게이머', icon: '🎮' },
  { id: 'esports-coach', title: '🎯 프로게이머 감독', icon: '🎯' },
  { id: 'teen-entrepreneur', title: '💼 10대 창업가', icon: '💼' },
  { id: 'student-leadership', title: '👑 학생 리더십', icon: '👑' },
  { id: 'prison', title: '🔒 수감 생활', icon: '🔒' },
  { id: 'developer', title: '💻 개발자', icon: '💻' },
  { id: 'youth-politics', title: '🏛️ 청년 정치', icon: '🏛️' },
  { id: 'small-business', title: '🏪 자영업', icon: '🏪' },
  { id: 'regular-employee', title: '💼 정규직 직장인', icon: '💼' },
  { id: 'logistics', title: '🚚 물류직', icon: '🚚' },
  { id: 'english-teacher', title: '🌐 영어 강사', icon: '🌐' },
  { id: 'romance', title: '💕 연애', icon: '💕' },
  { id: 'streamer', title: '🎥 스트리머', icon: '🎥' },
  { id: 'doctor', title: '⚕️ 의사', icon: '⚕️' },
  { id: 'civil-servant-route', title: '🏛️ 공무원 루트', icon: '🏛️' },
  { id: 'police', title: '👮 경찰', icon: '👮' },
  { id: 'lawyer', title: '⚖️ 변호사', icon: '⚖️' },
  { id: 'trader', title: '💹 주식 트레이더', icon: '💹' },
  { id: 'teacher-route', title: '📚 교사 루트', icon: '📚' },
  { id: 'con-artist', title: '🃏 사기꾼', icon: '🃏' },
  { id: 'vehicle-thief', title: '🚗 차량 절도범', icon: '🚗' },
  { id: 'red-handed', title: '🚨 현행범', icon: '🚨' }
];

//  재능·재산 목록(17장/재산 상세) - functions/game-data.js의 addTalent/addAsset
//  id·label과 반드시 같아야 한다(서버가 클라이언트에 따로 안 내려주므로 수동
//  동기화, 2026-08-23 사용자 지시 - "나의 도감에 [재산 해금], [재능 해금]도
// 추가해줘"). 새 재능·재산이 추가되면 여기에도 그대로 이어 붙이면 된다.
const TALENTS_META = [
  { id: 'arts', title: '🎵 음악', icon: '🎵' },
  { id: 'math', title: '🔢 수학', icon: '🔢' },
  { id: 'dance', title: '💃 춤', icon: '💃' },
  { id: 'speaking', title: '🗣️ 말솜씨', icon: '🗣️' },
  { id: 'sports', title: '🏃 운동', icon: '🏃' },
  { id: 'gaming', title: '🎮 게임', icon: '🎮' },
  { id: 'business', title: '💼 사업 수완', icon: '💼' },
  { id: 'leadership', title: '👑 리더십', icon: '👑' },
  { id: 'acting', title: '🎭 연기', icon: '🎭' },
  { id: 'hidden-talent', title: '✨ 숨은 끼', icon: '✨' },
  { id: 'coding', title: '💻 코딩', icon: '💻' },
  { id: 'language', title: '🌐 어학', icon: '🌐' },
  { id: 'electrical', title: '⚡ 전기', icon: '⚡' }
];
const ASSETS_META = [
  { id: 'lottery-ticket', title: '🎟️ 복권', icon: '🎟️' },
  { id: 'insurance', title: '🛡️ 보험', icon: '🛡️' },
  { id: 'seed-money', title: '💰 종잣돈', icon: '💰' },
  { id: 'bonus-cash', title: '💰 성과급 목돈', icon: '💰' },
  { id: 'first-car', title: '🚗 중고차', icon: '🚗' },
  { id: 'fine-jewelry', title: '💍 예물/보석', icon: '💍' },
  { id: 'premium-appliances', title: '🛋️ 고급 가전', icon: '🛋️' },
  { id: 'maturity-savings', title: '💰 만기 적금', icon: '💰' },
  { id: 'first-home', title: '🏠 내 집', icon: '🏠' },
  { id: 'studio-unit', title: '🏢 오피스텔', icon: '🏢' },
  { id: 'commercial-unit', title: '🏬 상가', icon: '🏬' },
  { id: 'impulse-luxury-item', title: '✨ 충동 구매품', icon: '✨' },
  { id: 'bigger-home', title: '🏡 넓은 집', icon: '🏡' },
  { id: 'collectibles', title: '🎨 수집품', icon: '🎨' },
  { id: 'severance-payout', title: '💰 퇴직금', icon: '💰' },
  { id: 'vacation-home', title: '🏖️ 별장', icon: '🏖️' },
  { id: 'compact-car', title: '🚙 소형차', icon: '🚙' },
  { id: 'time-loop-ticket', title: '⏳ 100년의 기억', icon: '⏳' },
  { id: 'time-loop-declined', title: '⏳ 흘려보낸 기회', icon: '⏳' },
  //  주식 투자(2026-08-28, 56장 D항) - 종목마다 id가 달라 개별 도감 칸을 만들 수
  // 없어서, 어떤 종목이든 한 번이라도 사면 해금되는 단일 범주 칸.
  { id: 'stock-investment', title: '📈 주식 투자', icon: '📈' },
  { id: 'stolen-car', title: '🚗 중고차(절도)', icon: '🚗' },
  { id: 'secret-motorcycle', title: '🏍️ 오토바이(할부)', icon: '🏍️' },
  { id: 'tour-guide-license', title: '🪪 여행 가이드 자격증', icon: '🪪' }
];
// 직업 목록(2026-08-23, 사용자 지시 - "나의 도감에 직업도 추가해줘") - 재능·
//  재산과 완전히 같은 패턴. functions/game-data.js에서 setOccupation으로 쓰이는
// 모든 id·label을 그대로 옮겼다(ex-convict는 특정 선택지가 아니라 엔진 자동
// 규칙으로 붙는 직업이라 game-data.js엔 없지만 여기엔 포함).
const OCCUPATIONS_META = [
  { id: 'actor-newcomer', title: '🎭 무명 배우', icon: '🎭' },
  { id: 'artist-writer', title: '🎨 예술가', icon: '🎨' },
  { id: 'recognized-artist', title: '🖼️ 인정받는 작가', icon: '🖼️' },
  { id: 'veteran-artist', title: '🖌️ 원로 작가', icon: '🖌️' },
  { id: 'vtuber-avatar-artist', title: '💠 버추얼 아바타 작가', icon: '💠' },
  { id: 'career-changer', title: '✨ 진로 전환', icon: '✨' },
  { id: 'career-pivot', title: '🔄 커리어 전환자', icon: '🔄' },
  { id: 'civil-servant', title: '🏛️ 공무원', icon: '🏛️' },
  { id: 'class-president', title: '👑 전교 회장', icon: '👑' },
  { id: 'consultant', title: '🎤 컨설턴트/강사', icon: '🎤' },
  { id: 'entrepreneur', title: '🚀 창업가', icon: '🚀' },
  { id: 'esports-coach', title: '🎯 프로게이머 감독', icon: '🎯' },
  { id: 'ex-convict', title: '🔓 출소자', icon: '🔓' },
  { id: 'healthcare-worker', title: '🏥 의료직', icon: '🏥' },
  { id: 'idol', title: '⭐ 아이돌', icon: '⭐' },
  { id: 'inmate', title: '🔒 수감자', icon: '🔒' },
  { id: 'job-changed', title: '🏢 이직 후 직장인', icon: '🏢' },
  { id: 'junior-developer', title: '💻 주니어 개발자', icon: '💻' },
  { id: 'logistics-worker', title: '🚚 물류직', icon: '🚚' },
  { id: 'national-athlete', title: '🥇 축구 국가대표', icon: '🥇' },
  { id: 'office-worker', title: '💼 정규직 직장인', icon: '💼' },
  { id: 'pro-athlete', title: '⚽ 프로 축구선수', icon: '⚽' },
  { id: 'pro-gamer', title: '🎮 프로게이머', icon: '🎮' },
  { id: 'public-corp-employee', title: '🏢 공기업 직원', icon: '🏢' },
  { id: 're-employed', title: '💼 재취업', icon: '💼' },
  { id: 'retired', title: '🌿 은퇴자', icon: '🌿' },
  { id: 'rising-actor', title: '🎬 라이징 배우', icon: '🎬' },
  { id: 'sales-rep', title: '💼 영업직', icon: '💼' },
  { id: 'senior-developer', title: '👨‍💻 시니어 개발자', icon: '👨‍💻' },
  { id: 'small-business-owner', title: '🏪 자영업자', icon: '🏪' },
  { id: 'soccer-manager', title: '🧢 축구 감독', icon: '🧢' },
  { id: 'startup-founder', title: '🚀 초기 창업가', icon: '🚀' },
  { id: 'student-athlete', title: '⚽ 축구 유망주', icon: '⚽' },
  { id: 'student-council-president', title: '👑 대학 학생회장', icon: '👑' },
  { id: 'teacher', title: '📚 교사', icon: '📚' },
  { id: 'team-lead', title: '📈 팀장/부서장', icon: '📈' },
  { id: 'tech-worker', title: '🔧 기술직 사원', icon: '🔧' },
  { id: 'teen-entrepreneur', title: '💼 10대 창업가', icon: '💼' },
  { id: 'trainee', title: '🎤 연습생', icon: '🎤' },
  { id: 'veteran-actor', title: '🏆 베테랑 배우', icon: '🏆' },
  { id: 'volunteer-work', title: '🤝 재능기부/파트타임', icon: '🤝' },
  { id: 'local-council-candidate', title: '🗳️ 지방의회 후보', icon: '🗳️' },
  { id: 'local-council-member', title: '🏛️ 지방의원', icon: '🏛️' },
  { id: 'english-teacher', title: '🌐 영어 강사', icon: '🌐' },
  { id: 'streamer', title: '🎥 스트리머', icon: '🎥' },
  { id: 'top-of-class', title: '📖 전교 1등', icon: '📖' },
  { id: 'med-student', title: '🩺 의대생', icon: '🩺' },
  { id: 'intern-resident', title: '🩺 전공의', icon: '🩺' },
  { id: 'doctor', title: '⚕️ 의사', icon: '⚕️' },
  { id: 'vehicle-thief', title: '🚗 차량 절도범', icon: '🚗' },
  { id: 'law-student', title: '📚 법학도', icon: '📚' },
  { id: 'con-artist', title: '🃏 사기꾼', icon: '🃏' },
  { id: 'junior-trader', title: '💹 주니어 트레이더', icon: '💹' },
  { id: 'trader', title: '💹 트레이더', icon: '💹' },
  { id: 'fund-manager', title: '💰 펀드매니저', icon: '💰' },
  { id: 'police-cadet', title: '👮 경찰 교육생', icon: '👮' },
  { id: 'detective', title: '👮 형사', icon: '👮' },
  { id: 'tour-guide', title: '🧳 여행 가이드', icon: '🧳' },
  { id: 'trainee-lawyer', title: '⚖️ 수습 변호사', icon: '⚖️' },
  { id: 'associate-lawyer', title: '🏢 로펌 변호사', icon: '🏢' },
  { id: 'solo-lawyer', title: '⚖️ 개업 변호사', icon: '⚖️' },
  { id: 'civil-servant-7th-grade', title: '🏛️ 7급 공무원', icon: '🏛️' },
  { id: 'civil-servant-5th-grade', title: '🏛️ 5급 사무관', icon: '🏛️' },
  { id: 'civil-servant-senior-official', title: '🏛️ 서기관', icon: '🏛️' },
  { id: 'head-teacher', title: '📚 부장교사', icon: '📚' },
  { id: 'vice-principal', title: '📚 교감', icon: '📚' },
  { id: 'principal', title: '📚 교장', icon: '📚' }
];

const collectionModal = document.getElementById('collectionModal');
const collectionLoggedOut = document.getElementById('collectionLoggedOut');
const collectionLoggedIn = document.getElementById('collectionLoggedIn');
const collectionProgress = document.getElementById('collectionProgress');
const collectionGrid = document.getElementById('collectionGrid');
const collectionRouteProgress = document.getElementById('collectionRouteProgress');
const collectionRouteGrid = document.getElementById('collectionRouteGrid');
const collectionTalentProgress = document.getElementById('collectionTalentProgress');
const collectionTalentGrid = document.getElementById('collectionTalentGrid');
const collectionAssetProgress = document.getElementById('collectionAssetProgress');
const collectionAssetGrid = document.getElementById('collectionAssetGrid');
const collectionOccupationProgress = document.getElementById('collectionOccupationProgress');
const collectionOccupationGrid = document.getElementById('collectionOccupationGrid');

function renderMetaGrid(gridEl, progressEl, meta, unlockedIds, progressLabel) {
  gridEl.innerHTML = '';
  meta.forEach((e) => {
    const unlocked = unlockedIds.includes(e.id);
    const card = document.createElement('div');
    // 미해금이어도 이름은 그대로 공개한다(2026-08-22, 사용자 지시 - "???" 대신
    //  이름 표시) - 아이콘만 자물쇠로 가려서 "아직 못 겪었다"는 표시만 남긴다.
    card.className = 'collection-card' + (unlocked ? '' : ' locked');
    card.innerHTML = '<span class="cc-icon">' + (unlocked ? e.icon : '🔒') + '</span><span class="cc-title">' + escapeHtml(e.title) + '</span>';
    gridEl.appendChild(card);
  });
  progressEl.textContent = progressLabel + ' ' + meta.length + '종 중 ' + unlockedIds.length + '개 해금';
}

// 로그인 여부(구글·카카오·스트리머 인증 중 하나) 판별 - users/{uid}는 이
//  생태계 다른 프로젝트가 이미 쓰는 공유 노드라 그 필드를 그대로 읽는다.
async function refreshCollectionView() {
  if (!currentUser || !lifePublicId) return;
  const userSnap = await get(ref(sharedDb, 'users/' + currentUser.uid));
  const userData = userSnap.val() || {};
  const isLoggedIn = !!(userData.googleLinked || userData.kakaoLinked || userData.streamerVerified);
  if (!isLoggedIn) {
    collectionLoggedOut.classList.remove('hidden');
    collectionLoggedIn.classList.add('hidden');
    return;
  }
  collectionLoggedOut.classList.add('hidden');
  collectionLoggedIn.classList.remove('hidden');
  const collectionSnap = await get(ref(db, 'lifeGame/collection/' + currentUser.uid));
  const collectionData = collectionSnap.val() || {};
  renderMetaGrid(collectionGrid, collectionProgress, ENDINGS_META, Object.keys(collectionData.endings || {}), '엔딩');
  renderMetaGrid(collectionRouteGrid, collectionRouteProgress, ROUTES_META, Object.keys(collectionData.routes || {}), '루트');
  renderMetaGrid(collectionTalentGrid, collectionTalentProgress, TALENTS_META, Object.keys(collectionData.talents || {}), '재능');
  renderMetaGrid(collectionAssetGrid, collectionAssetProgress, ASSETS_META, Object.keys(collectionData.assets || {}), '재산');
  renderMetaGrid(collectionOccupationGrid, collectionOccupationProgress, OCCUPATIONS_META, Object.keys(collectionData.occupations || {}), '직업');
}

document.getElementById('openCollectionBtn').addEventListener('click', () => {
  collectionModal.classList.remove('hidden');
  refreshCollectionView();
});
document.getElementById('closeCollectionBtn').addEventListener('click', () => {
  collectionModal.classList.add('hidden');
});
document.getElementById('collectionLoginBtn').addEventListener('click', () => {
  collectionModal.classList.add('hidden');
  // 로그인 뒤 도감을 다시 열어 하던 일을 이어 간다.
  seriesLogin.open({ then: () => { collectionModal.classList.remove('hidden'); refreshCollectionView(); } });
});

// 관리자 패널(2026-09-09) - 이 게임 자체 백엔드에 이미 있던 관리 기능(후기/
// 갤러리 삭제, 저장 슬롯 삭제)을 한곳에 모은 탭. isAdminUser가 true일 때만
// 헤더 버튼이 보이고(checkAdminStatus에서 토글), 후기 신고만 관리자 권한으로
// 별도 실시간 구독한다. 신고된 후기 내용은 기존 공개 후기 구독과 ID로 연결한다.
const openAdminPanelBtn = document.getElementById('openAdminPanelBtn');
const adminPanelModal = document.getElementById('adminPanelModal');
const adminReviewListEl = document.getElementById('adminReviewList');
const adminReviewReportsListEl = document.getElementById('adminReviewReportsList');
const adminGalleryListEl = document.getElementById('adminGalleryList');
const adminPlaythroughUidInput = document.getElementById('adminPlaythroughUidInput');
const adminPlaythroughResultEl = document.getElementById('adminPlaythroughResult');

openAdminPanelBtn.addEventListener('click', () => {
  adminPanelModal.classList.remove('hidden');
  renderAdminReviewReports(latestReviewReportsVal, latestReviewsVal);
});
document.getElementById('closeAdminPanelBtn').addEventListener('click', () => {
  adminPanelModal.classList.add('hidden');
});

function renderAdminReviewList(val) {
  const entries = Object.keys(val).map((publicId) => Object.assign({ publicId }, val[publicId]));
  if (!entries.length) {
    adminReviewListEl.innerHTML = '<p class="empty-msg">등록된 후기가 없어요.</p>';
    return;
  }
  entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  adminReviewListEl.innerHTML = '<div class="admin-panel-list">' + entries.map((e) =>
    '<div class="admin-panel-row"><span class="admin-panel-row-text">' +
    '★' + (e.rating || 0) + ' · ' + escapeHtml(e.nickname || '(익명)') + ' · ' + escapeHtml(e.text || '') +
    '</span><button type="button" class="admin-review-row-delete-btn" data-public-id="' + e.publicId + '">삭제</button></div>'
  ).join('') + '</div>';
  adminReviewListEl.querySelectorAll('.admin-review-row-delete-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('이 후기를 삭제할까요? 되돌릴 수 없습니다.')) return;
      btn.disabled = true;
      try {
        await adminDeleteLifeGameReviewFn({ reviewPublicId: btn.dataset.publicId });
      } catch (e) {
        console.error('관리자 후기 삭제 실패:', e);
        alert('삭제에 실패했어요: ' + (e.message || e));
        btn.disabled = false;
      }
    });
  });
}

function renderAdminReviewReports(reports, reviews) {
  if (!isAdminUser) return;
  const entries = Object.keys(reports || {}).map((id) => Object.assign({ id }, reports[id] || {}));
  if (!entries.length) {
    adminReviewReportsListEl.innerHTML = '<p class="empty-msg">접수된 후기 신고가 없어요.</p>';
    return;
  }
  entries.sort((a, b) => (Number(b.reportedAt) || 0) - (Number(a.reportedAt) || 0));
  adminReviewReportsListEl.innerHTML = '<div class="admin-panel-list">' + entries.map((report) => {
    const publicId = String(report.reviewPublicId || report.reviewUid || '');
    const review = publicId ? (reviews || {})[publicId] : null;
    const reportedAt = Number(report.reportedAt);
    const dateText = Number.isFinite(reportedAt) && reportedAt > 0
      ? new Date(reportedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
      : '접수 시각 미상';
    const author = review
      ? [String(review.nickname || '').trim() || '익명', review.soopId ? '@' + review.soopId : ''].filter(Boolean).join(' · ')
      : '원문 후기를 찾을 수 없음';
    const rating = review && Number(review.rating) >= 1 && Number(review.rating) <= 5
      ? '★' + Number(review.rating) + '/5'
      : '별점 정보 없음';
    const body = review ? String(review.text || '').trim() : '';
    const reason = String(report.reason || '').trim();
    return '<article class="admin-review-report-row">' +
      '<div class="admin-review-report-meta">접수 ' + escapeHtml(dateText) + ' · 신고 ID ' + escapeHtml(report.id) + '</div>' +
      '<div><strong>' + escapeHtml(rating) + '</strong> · ' + escapeHtml(author) + '</div>' +
      '<div class="admin-review-report-meta">후기 ID ' + escapeHtml(publicId || '(알 수 없음)') +
        ' · 사유 ' + escapeHtml(reason || '미기재') + '</div>' +
      '<p class="admin-review-report-body' + (review ? '' : ' admin-review-report-missing') + '">' +
        escapeHtml(body || (review ? '(후기 본문 없음)' : '후기가 삭제됐거나 아직 공개 후기 데이터를 불러오지 못했어요.')) +
      '</p></article>';
  }).join('') + '</div>';
}

function renderAdminGalleryList(val) {
  const entries = Object.keys(val)
    .map((id) => Object.assign({ id }, val[id]))
    .sort((a, b) => (b.sharedAt || 0) - (a.sharedAt || 0));
  if (!entries.length) {
    adminGalleryListEl.innerHTML = '<p class="empty-msg">공유된 인생이 없어요.</p>';
    return;
  }
  adminGalleryListEl.innerHTML = '<div class="admin-panel-list">' + entries.map((e) =>
    '<div class="admin-panel-row"><span class="admin-panel-row-text">' +
    escapeHtml(e.streamerName || '이름 없음') + ' · ' + escapeHtml((e.ending && e.ending.title) || '') +
    '</span><button type="button" class="admin-gallery-row-delete-btn" data-id="' + e.id + '">삭제</button></div>'
  ).join('') + '</div>';
  adminGalleryListEl.querySelectorAll('.admin-gallery-row-delete-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('이 갤러리 항목을 삭제할까요? 되돌릴 수 없습니다.')) return;
      btn.disabled = true;
      try {
        await adminDeleteGalleryEntryFn({ entryId: btn.dataset.id });
      } catch (e) {
        console.error('관리자 갤러리 삭제 실패:', e);
        alert('삭제에 실패했어요: ' + (e.message || e));
        btn.disabled = false;
      }
    });
  });
}

document.getElementById('adminDeletePlaythroughBtn').addEventListener('click', async () => {
  const targetUid = adminPlaythroughUidInput.value.trim();
  if (!targetUid) return alert('삭제할 유저의 uid를 입력해주세요.');
  if (!confirm('uid "' + targetUid + '"의 저장 슬롯을 삭제할까요? 되돌릴 수 없습니다.')) return;
  const btn = document.getElementById('adminDeletePlaythroughBtn');
  btn.disabled = true;
  try {
    await adminDeletePlaythroughFn({ targetUid });
    adminPlaythroughResultEl.textContent = '✅ 삭제했어요: ' + targetUid;
    adminPlaythroughUidInput.value = '';
  } catch (e) {
    console.error('관리자 플레이스루 삭제 실패:', e);
    adminPlaythroughResultEl.textContent = '❌ 삭제 실패: ' + (e.message || e);
  } finally {
    btn.disabled = false;
  }
});

//  ------------------------------------------------------------
// 1) 스트리머 검색 - {id,name} 목록을 정적 파일(streamer-names.json, 수동 스크립트로만
//  갱신)에서 받던 걸 RTDB 파생 노드(streamerNames)로 전환(2026-09) - 새 종목이
// stocks에 등록돼도 사람이 스크립트를 안 돌리면 검색에 며칠씩 안 나타나는 문제가
//  반복돼서, /stocks 변경을 감시하는 Cloud Function 트리거(soop-stock-market의
// syncStreamerNameOnStockChange)가 이름만 뽑은 가벼운 파생 노드를 자동으로 최신화하게
// 바꿨다. stocks 노드를 직접 구독하지 않는 이유는 그대로 유효 - 가격·거래량이 거래마다
//  계속 바뀌는 무거운 노드라 이 검색엔 안 쓰는 필드까지 실시간으로 받게 된다.
//  streamerNamesMeta/updatedAt(작은 값 하나)만 먼저 확인해서 localStorage 캐시와
// 같으면 재다운로드 없이 캐시를 그대로 쓰고, 다를 때만 streamerNames 전체를 다시
// 받는다 - onValue(실시간 구독)는 쓰지 않는다(거래마다 재전송되는 문제 재발 방지).
//  ------------------------------------------------------------
let allStocks = [];
const STREAMER_NAMES_CACHE_KEY = 'slgStreamerNamesCache';
async function loadStreamerNames() {
  try {
    const metaSnap = await get(ref(sharedDb, 'streamerNamesMeta/updatedAt'));
    const remoteUpdatedAt = metaSnap.val();
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(STREAMER_NAMES_CACHE_KEY) || 'null'); } catch (e) {}
    if (cached && cached.updatedAt === remoteUpdatedAt && Array.isArray(cached.names)) {
      allStocks = cached.names;
      return;
    }
    const namesSnap = await get(ref(sharedDb, 'streamerNames'));
    const data = namesSnap.val() || {};
    const names = Object.keys(data).map((id) => ({ id, name: data[id] }));
    allStocks = names;
    try { localStorage.setItem(STREAMER_NAMES_CACHE_KEY, JSON.stringify({ updatedAt: remoteUpdatedAt, names })); } catch (e) {}
  } catch (e) {
    console.error('스트리머 이름 목록을 불러오지 못했습니다:', e);
  }
}
loadStreamerNames();

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

//  wireStreamerSearch(2026-08-28, 56장 D항 - "검색 input+결과 목록을
//  매개변수화한 함수로 리팩터링해서 재사용" 확정 지시 반영) - 시작화면 검색과
// 매수 모달 검색이 완전히 같은 로직(allStocks 필터 → streamer-row 렌더 →
// 클릭 콜백)을 각자 복사해 쓰던 걸 하나로 합쳤다. onPick(name, id)만
// 화면마다 다르게 넘기면 된다.
function wireStreamerSearch(inputEl, resultsEl, emptyMsg, onPick) {
  inputEl.addEventListener('input', () => {
    const q = inputEl.value.trim();
    resultsEl.innerHTML = '';
    if (!q) return;
    const matches = allStocks.filter((s) => s.name.includes(q)).slice(0, 12);
    if (!matches.length) {
      resultsEl.innerHTML = '<p class="empty-msg">' + emptyMsg + '</p>';
      return;
    }
    matches.forEach((s) => {
      const row = document.createElement('div');
      row.className = 'streamer-row';
      row.innerHTML = '<span>' + escapeHtml(s.name) + '</span>';
      row.addEventListener('click', () => onPick(s.name, s.id));
      resultsEl.appendChild(row);
    });
  });
}

const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');
wireStreamerSearch(searchInput, searchResults, '일치하는 스트리머가 없어요. 이름을 직접 입력해도 괜찮아요.', selectStreamer);

// ------------------------------------------------------------
// 주식 매수 검색 모달(2026-08-28, 56장 D항) - 위 시작화면 검색과 같은
//  allStocks(streamerNames RTDB 파생 노드) 데이터를 재사용하되, 결과 클릭 시
//  selectStreamer가 아니라 pendingStockChoiceId를 채워 submitChoice로
// 이어지는 별도 콜백(selectStockToBuy)으로 분기한다.
//  ------------------------------------------------------------
const buyStockModal = document.getElementById('buyStockModal');
const buyStockSearchInput = document.getElementById('buyStockSearchInput');
const buyStockSearchResults = document.getElementById('buyStockSearchResults');
let pendingStockChoiceId = null;
let stockModalOpening = false;
let stockModalAnimationToken = 0;
const STOCK_MOTION_REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const STOCK_MODAL_SLIDE_MS = STOCK_MOTION_REDUCED ? 0 : 320;

wireStreamerSearch(buyStockSearchInput, buyStockSearchResults, '일치하는 스트리머가 없어요.', selectStockToBuy);

function positionStockModalPointer() {
  const link = document.querySelector('#devbarTrack a[data-game-id="stockMarket"]');
  const devbar = document.getElementById('devbar');
  if (devbar) {
    const bottom = Math.max(0, Math.round(devbar.getBoundingClientRect().bottom));
    buyStockModal.style.setProperty('--stock-modal-top', (bottom + 20) + 'px');
  }
  if (!link) return;
  const box = buyStockModal.querySelector('.stock-modal-box');
  if (!box) return;
  const linkRect = link.getBoundingClientRect();
  const boxRect = box.getBoundingClientRect();
  if (!boxRect.width) return;
  const center = linkRect.left + (linkRect.width / 2);
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const maxLeft = Math.max(20, viewportWidth - boxRect.width - 20);
  const left = Math.max(20, Math.min(maxLeft, center - (boxRect.width / 2)));
  buyStockModal.style.setProperty('--stock-modal-left', Math.round(left) + 'px');
  const nextBoxRect = box.getBoundingClientRect();
  const leftPercent = Math.max(8, Math.min(92, ((center - nextBoxRect.left) / nextBoxRect.width) * 100));
  box.style.setProperty('--stock-modal-pointer-left', leftPercent + '%');
}

async function openBuyStockModal(choiceId) {
  if (stockModalOpening || !choiceId) return;
  stockModalOpening = true;
  pendingStockChoiceId = choiceId;
  //  주식 선택지가 있는 위치가 화면 아래쪽일 수 있으므로, 클릭 즉시
  //  페이지를 상단으로 올려 devbar 아래 말풍선 모달을 바로 보여준다.
  window.scrollTo({ top: 0, behavior: 'auto' });
  disableChoiceList();
  buyStockSearchInput.value = '';
  buyStockSearchResults.innerHTML = '';
  stockModalAnimationToken += 1;
  buyStockModal.classList.remove('is-exiting', 'is-arrived');
  buyStockModal.classList.remove('hidden');
  positionStockModalPointer();
  void buyStockModal.offsetWidth;
  buyStockModal.classList.add('is-entering');
  window.setTimeout(() => {
    if (!buyStockModal.classList.contains('is-entering')) return;
    buyStockModal.classList.add('is-arrived');
  }, STOCK_MODAL_SLIDE_MS);
  stockModalOpening = false;
}

function closeBuyStockModal(onClosed) {
  const callback = typeof onClosed === 'function' ? onClosed : function () {};
  if (buyStockModal.classList.contains('hidden')) {
    pendingStockChoiceId = null;
    stockModalOpening = false;
    callback();
    return;
  }
  const token = ++stockModalAnimationToken;
  stockModalOpening = false;
  pendingStockChoiceId = null;
  buyStockModal.classList.remove('is-entering', 'is-arrived');
  buyStockModal.classList.add('is-exiting');
  window.setTimeout(() => {
    if (token !== stockModalAnimationToken) return;
    buyStockModal.classList.add('hidden');
    buyStockModal.classList.remove('is-exiting');
    callback();
  }, STOCK_MODAL_SLIDE_MS);
}

document.getElementById('closeBuyStockBtn').addEventListener('click', () => {
  closeBuyStockModal(() => {
    Array.from(choiceList.children).forEach((el) => { if (el.tagName === 'BUTTON') el.disabled = false; });
  });
});

async function selectStockToBuy(name, id) {
  if (!pendingStockChoiceId) return;
  const choiceId = pendingStockChoiceId;
  closeBuyStockModal(() => pickChoice(choiceId, { stockId: id, stockName: name }));
}

// ------------------------------------------------------------
// 주식 매도 모달(2026-08-28, 56장 D항) - renderAssetsInto가 5의 배수 나이일
// 때만 뱃지에 click 리스너를 달아서 여는 화면. submitChoice와 달리 턴을
// 넘기지 않는 별도 액션(sellStock)이라, 성공 시 응답으로 내려온
//  stats/cashHoldings/assets만 화면에 반영하고 다음 선택지는 그대로 둔다.
// ------------------------------------------------------------
const sellStockModal = document.getElementById('sellStockModal');
const sellStockTitle = document.getElementById('sellStockTitle');
const sellStockInfo = document.getElementById('sellStockInfo');
let pendingSellAsset = null;

function openSellStockModal(asset) {
  pendingSellAsset = asset;
  const price = typeof asset.currentPrice === 'number' ? asset.currentPrice : asset.buyPrice;
  const ratio = price / asset.buyPrice;
  //  매도 시 기본 원금 + 차익×5(2026-08-31, 사용자 지시) - functions/index.js
  //  sellStock의 INVESTMENT_PRINCIPAL_WON·5배 증폭과 반드시 같은 공식 유지.
  const estimatedProfitWon = Math.round(10000000 * (ratio - 1)) * 5;
  sellStockTitle.textContent = '📈 ' + asset.label + ' 매도';
  sellStockInfo.textContent = '매수가 ' + asset.buyPrice.toLocaleString() + '원 → 현재가 ' + price.toLocaleString() + '원. '
    + '지금 판매하면 약 ' + estimatedProfitWon.toLocaleString() + '원의 ' + (estimatedProfitWon >= 0 ? '차익' : '손실') + '이 발생해요.';
  sellStockModal.classList.remove('hidden');
}

document.getElementById('closeSellStockBtn').addEventListener('click', () => {
  sellStockModal.classList.add('hidden');
  pendingSellAsset = null;
});

document.getElementById('confirmSellStockBtn').addEventListener('click', async () => {
  if (!pendingSellAsset) return;
  const stockId = pendingSellAsset.id;
  const confirmBtn = document.getElementById('confirmSellStockBtn');
  confirmBtn.disabled = true;
  try {
    const res = await sellStockFn({ stockId });
    sellStockModal.classList.add('hidden');
    pendingSellAsset = null;
    renderStatBars(statBars, res.data.stats);
    renderAssets(res.data.assets, lastKnownAgeRange);
    renderCashHoldings(cashHoldingsEl, res.data.cashHoldings);
    showToast((res.data.profitWon >= 0 ? '📈 ' : '📉 ') + Math.abs(res.data.profitWon).toLocaleString() + '원 ' + (res.data.profitWon >= 0 ? '차익 실현!' : '손실 확정'));
  } catch (e) {
    console.error('매도 실패:', e);
    if (e.details && e.details.reason === 'stock-frozen') {
      showToast('🧊 거래 정지(동결) 중인 종목이에요');
    } else {
      alert('매도를 처리하지 못했어요: ' + (e.message || e));
    }
  } finally {
    confirmBtn.disabled = false;
  }
});

// 투자 부동산 매도 모달. 보유 목록을 서버에서 받아 각 매물의 마지막 시세로 판매한다.
const sellPropertyModal = document.getElementById('sellPropertyModal');
const sellPropertyList = document.getElementById('sellPropertyList');
function openPropertySaleModal(properties) {
  sellPropertyList.innerHTML = '';
  if (!properties.length) {
    sellPropertyList.textContent = '판매할 투자 부동산이 없어요.';
  } else {
    properties.forEach((property) => {
      const row = document.createElement('div');
      row.className = 'property-sale-row';
      const details = document.createElement('span');
      details.textContent = property.label + ' · 매입가 ' + (property.buyPrice || 100000000).toLocaleString() + '원 → 현재가 ' + (property.currentPrice || property.buyPrice || 100000000).toLocaleString() + '원';
      const button = document.createElement('button');
      button.className = 'primary';
      button.type = 'button';
      button.textContent = '이 부동산 판매';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const res = await sellLifeGameInvestmentPropertyFn({ propertyId: property.id });
          renderStatBars(statBars, res.data.stats);
          renderAssets(res.data.assets, lastKnownAgeRange);
          renderCashHoldings(cashHoldingsEl, res.data.cashHoldings);
          if (!(res.data.assets || []).some((asset) => asset && String(asset.id).startsWith('investment-property-'))) {
            Array.from(choiceList.children).forEach((el) => {
              if (el.dataset && el.dataset.choiceId && el.dataset.choiceId.startsWith('cash-property-sale-')) el.disabled = true;
            });
          }
          showToast('🏠 ' + res.data.sellPrice.toLocaleString() + '원에 부동산을 판매했어요');
          row.remove();
          if (!sellPropertyList.querySelector('.property-sale-row')) sellPropertyList.textContent = '판매할 투자 부동산이 없어요.';
        } catch (e) {
          console.error('투자 부동산 매도 실패:', e);
          alert('부동산 매도를 처리하지 못했어요: ' + (e.message || e));
          button.disabled = false;
        }
      });
      row.append(details, button);
      sellPropertyList.appendChild(row);
    });
  }
  sellPropertyModal.classList.remove('hidden');
}
document.getElementById('closeSellPropertyBtn').addEventListener('click', () => {
  sellPropertyModal.classList.add('hidden');
  Array.from(choiceList.children).forEach((el) => { if (el.tagName === 'BUTTON') el.disabled = false; });
});

// 투자 예금상품 해지 모달. 원금을 돌려받고 보유자산에서 제거하므로 이후 턴의
//  이자 지급도 중단된다. 이미 현금으로 지급된 과거 이자는 그대로 유지한다.
const sellInterestInvestmentModal = document.getElementById('sellInterestInvestmentModal');
const sellInterestInvestmentList = document.getElementById('sellInterestInvestmentList');
function openInterestInvestmentSaleModal(investments) {
  sellInterestInvestmentList.innerHTML = '';
  sellInterestInvestmentList.dataset.noAssetsAfterSale = 'false';
  if (!investments.length) {
    sellInterestInvestmentList.textContent = '판매할 투자 예금상품이 없어요.';
    sellInterestInvestmentList.dataset.noAssetsAfterSale = 'true';
  } else {
    investments.forEach((investment) => {
      const row = document.createElement('div');
      row.className = 'property-sale-row interest-investment-sale-row';
      const details = document.createElement('span');
      const principal = Number(investment.principalWon) || 100000000;
      const interest = Math.round(principal * (Number(investment.interestRatePerTurn) || 0.05));
      details.textContent = investment.label + ' · 돌려받을 원금 ' + principal.toLocaleString() + '원 · 매 턴 이자 ' + interest.toLocaleString() + '원';
      const button = document.createElement('button');
      button.className = 'primary';
      button.type = 'button';
      button.textContent = '이 예금 해지';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const res = await sellLifeGameInterestInvestmentFn({ investmentId: investment.id });
          renderStatBars(statBars, res.data.stats);
          renderAssets(res.data.assets, lastKnownAgeRange);
          renderCashHoldings(cashHoldingsEl, res.data.cashHoldings);
          row.remove();
          if (!sellInterestInvestmentList.querySelector('.interest-investment-sale-row')) {
            sellInterestInvestmentList.textContent = '판매할 투자 예금상품이 없어요.';
            sellInterestInvestmentList.dataset.noAssetsAfterSale = 'true';
          }
          showToast('💰 ' + res.data.sellPrice.toLocaleString() + '원에 투자 예금상품을 해지했어요');
        } catch (e) {
          console.error('투자 예금상품 해지 실패:', e);
          alert('예금상품을 해지하지 못했어요: ' + (e.message || e));
          button.disabled = false;
        }
      });
      row.append(details, button);
      sellInterestInvestmentList.appendChild(row);
    });
  }
  sellInterestInvestmentModal.classList.remove('hidden');
}
document.getElementById('closeSellInterestInvestmentBtn').addEventListener('click', () => {
  sellInterestInvestmentModal.classList.add('hidden');
  const noAssets = sellInterestInvestmentList.dataset.noAssetsAfterSale === 'true';
  Array.from(choiceList.children).forEach((el) => {
    if (el.tagName !== 'BUTTON') return;
    el.disabled = noAssets && el.dataset && el.dataset.choiceId && el.dataset.choiceId.startsWith('cash-interest-investment-sale-');
  });
});

// ------------------------------------------------------------
// DIY 제작 모달(63장 C항 3단계, 2026-09-02) - hardware-craft-trigger 선택지를
// 고르면 submitChoice가 나이를 넘기지 않고 곧장 opensCraftModal:true +
// craftProducts를 돌려준다(index.js 참고). 여기서 그 응답으로 모달을 채우고,
// 완성품을 고를 때마다 craftDiyItem을 별도 호출한다 - 이 호출도 나이를 넘기지
// 않으므로 모달을 여러 번 오가며 여러 개를 만들 수 있고, 닫은 뒤엔 여전히
//  같은 #choiceList의 선택지 중 하나를 골라야 실제로 나이가 넘어간다.
// ------------------------------------------------------------
const craftDiyModal = document.getElementById('craftDiyModal');
const craftDiyProductList = document.getElementById('craftDiyProductList');
const craftDiyLimit = document.getElementById('craftDiyLimit');
const craftDiyResult = document.getElementById('craftDiyResult');

function renderCraftDiyProducts(products, initialCraftCount, craftLimit) {
  let craftedCount = Math.max(0, Number(initialCraftCount) || 0);
  const maxCrafts = Math.max(1, Number(craftLimit) || 5);
  const updateCraftLimit = () => {
    const remaining = Math.max(0, maxCrafts - craftedCount);
    craftDiyLimit.textContent = remaining
      ? `이번 턴 제작 ${craftedCount}/${maxCrafts}개 · ${remaining}개 더 만들 수 있어요.`
      : `이번 턴 제작 ${maxCrafts}/${maxCrafts}개 · 다음 턴에 다시 만들 수 있어요.`;
    craftDiyProductList.querySelectorAll('button').forEach((button) => {
      if (craftedCount >= maxCrafts) button.disabled = true;
    });
  };
  craftDiyProductList.innerHTML = '';
  (products || []).forEach((product) => {
    const btn = document.createElement('button');
    btn.className = 'choice-btn';
    btn.textContent = product.label;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await craftDiyItemFn({ productId: product.id });
        craftedCount = Math.max(craftedCount + 1, Number(res.data.diyCraftCount) || 0);
        renderStatBars(statBars, res.data.stats);
        renderAssets(res.data.assets, lastKnownAgeRange);
        craftDiyResult.textContent = res.data.result;
        craftDiyResult.classList.remove('hidden');
        showToast('🔨 ' + res.data.crafted.label + ' 완성!');
      } catch (e) {
        console.error('제작 실패:', e);
        if (e.details && e.details.reason === 'craft-limit') {
          craftedCount = maxCrafts;
          craftDiyResult.textContent = '이번 턴에는 가구를 최대 5개까지 만들 수 있어요.';
          craftDiyResult.classList.remove('hidden');
          showToast('이번 턴 제작 한도에 도달했어요');
        } else {
          alert('제작을 처리하지 못했어요: ' + (e.message || e));
        }
      } finally {
        btn.disabled = craftedCount >= maxCrafts;
        updateCraftLimit();
      }
    });
    craftDiyProductList.appendChild(btn);
  });
  updateCraftLimit();
}

async function openCraftDiyModal(choiceId) {
  craftDiyResult.classList.add('hidden');
  craftDiyResult.textContent = '';
  craftDiyProductList.innerHTML = '<p class="pitch">불러오는 중...</p>';
  craftDiyModal.classList.remove('hidden');
  try {
    const res = await submitChoiceFn({ choiceId });
    renderCraftDiyProducts(res.data.craftProducts, res.data.diyCraftCount, res.data.diyCraftLimit);
  } catch (e) {
    console.error('제작 모달 열기 실패:', e);
    craftDiyModal.classList.add('hidden');
    alert('제작 메뉴를 불러오지 못했어요: ' + (e.message || e));
  }
}

document.getElementById('closeCraftDiyBtn').addEventListener('click', () => {
  craftDiyModal.classList.add('hidden');
});

//  ------------------------------------------------------------
//  DIY 완성품 판매 모달(63장 C항 4단계, 2026-09-02) - sellStockModal과 완전히
// 같은 구조. 주식과 달리 5의 배수 나이 제한 없이 언제든 클릭 가능(renderAssetsInto
// 참고) - 고정가 완성품이라 "적절한 매도 시점" 개념이 없어서.
//  ------------------------------------------------------------
const sellDiyModal = document.getElementById('sellDiyModal');
const sellDiyTitle = document.getElementById('sellDiyTitle');
const sellDiyInfo = document.getElementById('sellDiyInfo');
let pendingSellDiyAsset = null;

function openSellDiyModal(asset) {
  pendingSellDiyAsset = asset;
  sellDiyTitle.textContent = asset.label + ' 판매';
  sellDiyInfo.textContent = '이 완성품을 판매하면 소소한 부수입이 생겨요.';
  sellDiyModal.classList.remove('hidden');
}

document.getElementById('closeSellDiyBtn').addEventListener('click', () => {
  sellDiyModal.classList.add('hidden');
  pendingSellDiyAsset = null;
});

document.getElementById('confirmSellDiyBtn').addEventListener('click', async () => {
  if (!pendingSellDiyAsset) return;
  const assetId = pendingSellDiyAsset.id;
  const confirmBtn = document.getElementById('confirmSellDiyBtn');
  confirmBtn.disabled = true;
  try {
    const res = await sellDiyItemFn({ assetId });
    sellDiyModal.classList.add('hidden');
    pendingSellDiyAsset = null;
    renderStatBars(statBars, res.data.stats);
    renderAssets(res.data.assets, lastKnownAgeRange);
    renderCashHoldings(cashHoldingsEl, res.data.cashHoldings);
    showToast('💰 ' + res.data.soldLabel + ' 판매 완료!');
  } catch (e) {
    console.error('판매 실패:', e);
    alert('판매를 처리하지 못했어요: ' + (e.message || e));
  } finally {
    confirmBtn.disabled = false;
  }
});

// ------------------------------------------------------------
// 화면 전환 페이드 - 패널이 통째로 바뀌는 모든 지점(검색→이름짓기→게임 시작/
//  이어하기→다음 구간→엔딩)에서 뚝 끊기지 않고 페이드아웃 후 페이드인 되게
//  하는 공통 헬퍼. hidden 클래스는 display:none이라 그 자체로는 트랜지션이
//  안 되므로, 사라질 땐 opacity를 0으로 줄인 뒤에 hidden을 붙이고, 나타날 땐
// 반대로 hidden을 먼저 뗀 다음 opacity를 0→1로 올린다.
// ------------------------------------------------------------
const REDUCE_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const FADE_MS = REDUCE_MOTION ? 0 : 260;
//  setTimeout 스케줄링은 브라우저 부하에 따라 살짝 밀릴 수 있어, 콘텐츠를
//  실제로 교체/숨기는 타이밍은 CSS 트랜지션 재생 시간보다 이만큼 더 기다린다 -
//  트랜지션이 채 안 끝난 상태에서 내용이 바뀌어 보이는 걸 방지.
const SWAP_BUFFER_MS = REDUCE_MOTION ? 0 : 100;

// 알츠하이머(causesChoiceFadeout)를 갖고 있으면 선택지가 뜨자마자 10초에
//  걸쳐 서서히 투명해져 10초 후엔 완전히 안 보이게 된다 - 이건 화면
// 전환용 장식이 아니라 실제 게임 난이도(제한 시간)라서, 다른 트랜지션과
// 달리 prefers-reduced-motion과 무관하게 항상 10초로 고정한다.
const CHOICE_FADEOUT_MS = 10000;

function fadeOut(els) {
  const visible = els.filter((el) => el && !el.classList.contains('hidden'));
  if (!visible.length) return Promise.resolve();
  return new Promise((resolve) => {
    //  transition 프로퍼티와 opacity 값을 같은 틱에서 같이 바꾸면 크로미움이
    // "이전 상태"를 제대로 커밋하지 못해 트랜지션이 늦게 시작되거나 끝까지
    // 안 끝난 채로 다음 단계로 넘어가는 경우가 있다 - 그래서 먼저 transition을
    // 끈 채로 지금 상태(opacity:1)를 리플로우로 확정한 다음에야 실제 트랜지션을
    //  건다.
    visible.forEach((el) => { el.style.transition = 'none'; el.style.opacity = '1'; });
    void document.body.offsetWidth;
    visible.forEach((el) => {
      el.style.transition = 'opacity ' + FADE_MS + 'ms ease';
      el.style.opacity = '0';
    });
    setTimeout(() => {
      visible.forEach((el) => { el.classList.add('hidden'); el.style.opacity = ''; el.style.transition = ''; });
      resolve();
    }, FADE_MS + SWAP_BUFFER_MS);
  });
}

function fadeIn(els) {
  const list = els.filter(Boolean);
  list.forEach((el) => {
    el.classList.remove('hidden');
    el.style.transition = 'none';
    el.style.opacity = '0';
  });
  void document.body.offsetWidth; // 강제 리플로우 - opacity:0이 실제로 적용된 뒤에 트랜지션이 걸리게
  list.forEach((el) => {
    el.style.transition = 'opacity ' + FADE_MS + 'ms ease';
    el.style.opacity = '1';
  });
}

// ------------------------------------------------------------
//  세계관 상태 패널 (57장, 2026-08-29) - 평소엔 접힌 탭, 펼치면 lifeGame/worldState를
// 1회 조회해 5단계 텍스트 등급으로 표시. 게임 상호작용(선택/주사위) 시 자동으로 닫힘.
// ------------------------------------------------------------
const worldStatePanel = document.getElementById('worldStatePanel');
const worldStateTab = document.getElementById('worldStateTab');
const worldStateGrid = document.getElementById('worldStateGrid');
const worldStatePresence = document.getElementById('worldStatePresence');

function renderWorldStatePlayers(count) {
  if (typeof count !== 'number') return;
  worldStatePresence.textContent = '👥 지금까지 ' + count.toLocaleString('ko-KR') + '명이 플레이했어요';
  worldStatePresence.classList.remove('hidden');
}

// 청렴도/치안 계열 트래커는 rate가 오를수록 실제로는 "부패가 심해짐"/
// "범죄가 안 잡히고 넘어감"(나쁜 방향)을 뜻하는데, 이름은 '청렴도'·'치안'처럼
//  긍정적인 지표라 기본 tierLabels(낮음→높음)를 그대로 쓰면 "청렴도: 매우 높음"이
// "매우 부패함"을 가리키는 식으로 표시가 뒤집혀 보인다. 이 5개 트래커만
//  tierLabels를 반대로 줘서 rate가 오를수록(부패/범죄방치 심화) 화면엔 "매우
// 낮음"으로 향하게 한다(2026-09-01, 사용자 지시).
const CORRUPTION_STYLE_TIER_LABELS = ['매우 높음', '높음', '보통', '낮음', '매우 낮음'];
const WORLD_STATE_TRACKERS = [
  { key: 'teacherCorruption', name: '교사 청렴도', pairing: '교사 ↔ 학생', tierLabels: CORRUPTION_STYLE_TIER_LABELS },
  { key: 'policeCorruption', name: '경찰 청렴도', pairing: '경찰 ↔ 현행범', tierLabels: CORRUPTION_STYLE_TIER_LABELS },
  { key: 'publicSafety', name: '치안', pairing: '경찰 ↔ 시민', tierLabels: CORRUPTION_STYLE_TIER_LABELS },
  { key: 'doctorCorruption', name: '의사 청렴도', pairing: '의사 ↔ 환자', tierLabels: CORRUPTION_STYLE_TIER_LABELS },
  { key: 'politicianCorruption', name: '정치인 청렴도', pairing: '정치인 ↔ 시민', tierLabels: CORRUPTION_STYLE_TIER_LABELS },
  { key: 'teamLeadUnfairness', name: '팀장 공정성', pairing: '팀장 ↔ 직장인' },
  { key: 'lawyerDefenseQuality', name: '변호사 변론 품질', pairing: '변호사 ↔ 현행범' },
  { key: 'localEconomySentiment', name: '골목상권 경기', pairing: '직장인 ↔ 자영업자' },
  { key: 'civilServantService', name: '공무원 대민 서비스', pairing: '공무원 ↔ 시민' },
  { key: 'traderIntegrity', name: '금융업계 신뢰도', pairing: '트레이더 ↔ 시민' },
  { key: 'devCodeQuality', name: '개발자 서비스 안정성', pairing: '개발자 ↔ 자영업자·시민' },
  { key: 'entertainmentTrust', name: '연예계 여론·신뢰도', pairing: '연예계 ↔ 연예계' },
  { key: 'startupEcosystemHeat', name: '창업 생태계 열기', pairing: '창업가 ↔ 창업가' },
  { key: 'scamPrevalence', name: '사기 성행도', pairing: '사기꾼 ↔ 지인' },
  { key: 'tourGuideHonesty', name: '여행 가이드 정직도', pairing: '여행가이드 ↔ 관광객' },
  //  좀비 바이러스(62장, 2026-09-02) - 연구원이 최초로 유출하기 전까진
  // lifeGame/worldState에 이 키 자체가 없어 아래 renderWorldStateGrid의
  // "entry 없으면 카드 자체를 안 그림" 로직에 의해 패널에 자동으로 숨겨진다
  //  (원 요청 "좀비 바이러스가 처음으로 생기면 세계관 상태에 해당 스탯이
  //  표시" 그대로 - 별도 조건 분기 없이 기존 구조로 자연히 충족됨).
  // 5단계 라벨도 다른 트래커의 청렴도류 표현과 달리 확산 서사에 맞게
  // 전용 문구로 오버라이드.
  { key: 'zombieOutbreak', name: '좀비 바이러스 확산도', pairing: '연구원 · 군인 ↔ 시민',
    tierLabels: ['안정', '경계', '확산', '위험', '대재앙'] },
];

function worldStateTierLabel(rate, tierLabels) {
  const labels = tierLabels || ['매우 낮음', '낮음', '보통', '높음', '매우 높음'];
  if (typeof rate !== 'number' || Number.isNaN(rate)) return labels[2];
  if (rate < 0.2) return labels[0];
  if (rate < 0.4) return labels[1];
  if (rate < 0.6) return labels[2];
  if (rate < 0.8) return labels[3];
  return labels[4];
}

function renderWorldStateGrid(worldState) {
  worldStateGrid.innerHTML = '';
  const data = worldState || {};
  let any = false;
  WORLD_STATE_TRACKERS.forEach((tracker) => {
    const entry = data[tracker.key];
    if (!entry) return;
    any = true;
    const card = document.createElement('div');
    card.className = 'ws-card';
    card.innerHTML =
      '<span class="ws-card-name">' + tracker.name + '</span>' +
      '<span class="ws-card-pairing">' + tracker.pairing + '</span>' +
      '<span class="ws-card-tier">' + worldStateTierLabel(entry.rate, tracker.tierLabels) + '</span>';
    worldStateGrid.appendChild(card);
  });
  if (!any) {
    const empty = document.createElement('div');
    empty.className = 'ws-grid-empty';
    empty.textContent = '아직 기록된 세계관 상태가 없어요.';
    worldStateGrid.appendChild(empty);
  }
}

async function openWorldStatePanel() {
  worldStatePanel.classList.add('open');
  worldStateTab.setAttribute('aria-expanded', 'true');
  const meta = await fetchLifeMeta();
  if (meta && meta.world) {
    renderWorldStateGrid(meta.world.worldState || null);
    renderWorldStatePlayers(meta.players);
    return;
  }
  try {
    const snap = await get(ref(db, 'lifeGame/worldState'));
    renderWorldStateGrid(snap.exists() ? snap.val() : null);
  } catch (e) {
    console.error('세계관 상태 조회 실패:', e);
    renderWorldStateGrid(null);
  }
  try {
    const playersSnap = await get(ref(db, 'lifeGame/stats/totals/players'));
    renderWorldStatePlayers(playersSnap.val());
  } catch (e) {
    console.error('플레이한 유저 수 조회 실패:', e);
  }
}

function closeWorldStatePanel() {
  worldStatePanel.classList.remove('open');
  worldStateTab.setAttribute('aria-expanded', 'false');
}

function isWorldStatePanelOpen() {
  return worldStatePanel.classList.contains('open');
}

worldStateTab.addEventListener('click', () => {
  if (isWorldStatePanelOpen()) closeWorldStatePanel();
  else openWorldStatePanel();
});

let selectedStreamerId = null;
const searchSection = document.getElementById('searchSection');
//  검색 카드에서 분리된 독립 영역(2026-09-09) - searchSection과 항상 표시/숨김을
//  같이 한다(아래 fadeIn/fadeOut 호출부 전부에 짝지어 추가).
const reviewSection = document.getElementById('reviewSection');
const nameSection = document.getElementById('nameSection');
const nameInput = document.getElementById('nameInput');
function selectStreamer(name, id) {
  selectedStreamerId = id || null;
  nameInput.value = name;
  fadeOut([searchSection, reviewSection]).then(() => fadeIn([nameSection]));
}

document.getElementById('backToSearchBtn').addEventListener('click', async () => {
  await fadeOut([nameSection]);
  fadeIn([searchSection, reviewSection]);
  searchInput.focus();
});

//  ------------------------------------------------------------
// 계정당 저장 슬롯 1개 - 창을 껐다 다시 열어도 이어할 수 있게. 매 선택마다
// 서버가 이미 lifeGame/playthroughs/{uid}에 진행 상태를 저장해두므로
// (functions/index.js), 여기선 로그인 직후 그 저장이 있는지만 가볍게
// 직접 읽어서(.read가 본인 uid만 허용) 확인한다 - 함수 호출은 실제로
// "이어하기"를 누를 때만 한다.
//  ------------------------------------------------------------
const resumeSection = document.getElementById('resumeSection');
const resumeInfo = document.getElementById('resumeInfo');
const resumeBtn = document.getElementById('resumeBtn');
let sigOpeningStarted = false;

function maybeShowSigOpening() {
  if (sigOpeningStarted || !window.ojmMaybeShowBootSplash) return;
  sigOpeningStarted = true;
  //  초기 검색/이어하기 화면이 먼저 그려진 뒤 시그니처를 올려, 오프닝 종료 시
  // 사용자가 바로 상호작용할 수 있는 화면이 하위 레이어에 준비되게 한다.
  setTimeout(() => window.ojmMaybeShowBootSplash(() => {}), 80);
}

// 이어하기 확인 - 먼저 이 기기의 저장(localStorage)을 보고, 없을 때만 예전 서버 판을
// 한 번 읽는다(2026-12-21 전환 전 판 이어받기). 멀티플레이로 시작한 서버 판은 서버로 이어한다.
let pendingResume = null; // { kind: 'local', snap } | { kind: 'import', play } | { kind: 'server' }
async function checkResume(uid) {
  const local = readLocalSnapshot(uid);
  if (local && local.summary && !local.summary.completed) {
    pendingResume = { kind: 'local', snap: local };
    resumeInfo.textContent = (local.summary.streamerName || '이름 없음') + '님의 인생이 이 기기에 저장되어 있어요 (' + (local.summary.stageIndex + 1) + '번째 구간까지 진행).';
    fadeIn([resumeSection]);
    maybeShowSigOpening();
    return;
  }
  try {
    const snap = await get(ref(db, 'lifeGame/playthroughs/' + uid));
    const play = snap.val();
    if (play && !play.completed) {
      pendingResume = play.multiplayerEnabled ? { kind: 'server' } : { kind: 'import', play };
      resumeInfo.textContent = (play.streamerName || '이름 없음') + '님의 인생이 저장되어 있어요 (' + (play.stageIndex + 1) + '번째 구간까지 진행).';
      fadeIn([resumeSection]);
      maybeShowSigOpening();
      return;
    }
  } catch (e) {
    console.error('저장된 진행 확인 실패:', e);
  }
  fadeIn([searchSection, reviewSection]);
  maybeShowSigOpening();
}

resumeBtn.addEventListener('click', async () => {
  resumeBtn.disabled = true;
  try {
    if (pendingResume && pendingResume.kind !== 'server' && currentUser) {
      const LifeSession = await loadLifeSessionModule();
      if (pendingResume.kind === 'local') {
        const session = await LifeSession.replaySession(pendingResume.snap);
        localGame = { session, uid: currentUser.uid, lastAt: 0, reportedStocks: pendingResume.snap.reportedStocks || [] };
        const summary = pendingResume.snap.summary || {};
        if (summary.galleryEntryId && session.getPlay()) session.getPlay().galleryEntryId = summary.galleryEntryId;
        const acts = session.getActions();
        localGame.lastAt = acts.length ? acts[acts.length - 1].at : 0;
      } else {
        const session = LifeSession.createSession({ seed: newSeed(), world: await loadLifeWorld() });
        localGame = { session, uid: currentUser.uid, lastAt: 0, reportedStocks: [] };
        await runLocal('importPlay', { play: pendingResume.play, isAdmin: isAdminUser });
      }
    } else {
      localGame = null;
    }
    const res = await resumePlaythroughFn();
    await fadeOut([resumeSection]);
    if (res.data.completed) {
      showEnding(res.data.ending, res.data.stats, res.data.choiceHistory, res.data.familyMembers, res.data.occupationHistory, res.data.assets, res.data.cashHoldings, res.data.acquaintances, res.data.healthConditions, res.data.locationHistory, res.data.talents, res.data.hobbies, res.data.galleryEntryId);
    } else {
      await fadeOut([mainHeader]);
      renderStatBars(statBars, res.data.stats);
      renderAssets(res.data.assets, res.data.stage && res.data.stage.ageRange);
      renderCashHoldings(cashHoldingsEl, res.data.cashHoldings);
      renderHealthConditions(res.data.healthConditions);
      renderFamilyMembers(res.data.familyMembers);
      renderAcquaintances(res.data.acquaintances);
      renderCurrentOccupation(res.data.currentOccupation);
      renderCurrentLocation(res.data.currentLocation);
      renderTalents(res.data.talents);
      renderHobbies(res.data.hobbies);
      renderStage(res.data.stage);
      initAchievementBaseline(res.data);
      //  이어하기 시점엔 이미 진행 중이던 루트를 "방금 진입"으로 오인해 삽화를
      //  다시 띄우지 않도록, 보여주지 않고 상태만 기록해둔다.
      lastKnownRouteId = res.data.currentRoute ? res.data.currentRoute.id : null;
      initRouteTheme(res.data.currentRoute);
      enterHostMode();
      fadeIn([gameSection, worldStatePanel]);
    }
  } catch (e) {
    console.error('이어하기 실패:', e);
    alert('이어하지 못했어요: ' + (e.message || e));
    resumeBtn.disabled = false;
  }
});

document.getElementById('restartFreshBtn').addEventListener('click', async () => {
  pendingResume = null;
  await fadeOut([resumeSection]);
  fadeIn([searchSection, reviewSection]);
});

//  ------------------------------------------------------------
// 2) 인생 시작 + 3) 선택 진행
// ------------------------------------------------------------
const mainHeader = document.getElementById('mainHeader');
const gameSection = document.getElementById('gameSection');
const stageContent = document.getElementById('stageContent');
const stageName = document.getElementById('stageName');
const stageAge = document.getElementById('stageAge');
const storyText = document.getElementById('storyText');
const choiceList = document.getElementById('choiceList');
const resultBox = document.getElementById('resultBox');
const statBars = document.getElementById('statBars');
const nextBtn = document.getElementById('nextBtn');
const adminAutoPlayPanel = document.getElementById('adminAutoPlayPanel');
const autoPlayToggle = document.getElementById('autoPlayToggle');
const autoPlaySpeedRow = document.getElementById('autoPlaySpeedRow');
const autoPlaySpeedSlider = document.getElementById('autoPlaySpeedSlider');
const autoPlaySpeedLabel = document.getElementById('autoPlaySpeedLabel');
const autoPlayRouteRow = document.getElementById('autoPlayRouteRow');
const autoPlayRouteSelect = document.getElementById('autoPlayRouteSelect');
const autoPlayRestartRow = document.getElementById('autoPlayRestartRow');
const autoPlayRestartCheckbox = document.getElementById('autoPlayRestartCheckbox');
const startBtn = document.getElementById('startBtn');
const diceOverlay = document.getElementById('diceOverlay');
const DICE_REVEAL_MS = 2000;
const toast = document.getElementById('toast');
const toastMsg = document.getElementById('toastMsg');
const TOAST_MS = 2200;

let toastTimer = null;
// PC(마우스 사용 가능 기기)에서는 토스트를 화면 하단 고정 대신 마지막 마우스
// 위치 근처에 띄운다 - 모바일은 마우스 좌표 자체가 없으므로 기존 하단 고정
//  위치를 그대로 유지한다.
const IS_MOUSE_DEVICE = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
let lastMouseX = null;
let lastMouseY = null;
if (IS_MOUSE_DEVICE) {
  window.addEventListener('mousemove', (e) => { lastMouseX = e.clientX; lastMouseY = e.clientY; });
}
function showToast(message) {
  toastMsg.textContent = message;
  if (IS_MOUSE_DEVICE && lastMouseX !== null && lastMouseY !== null) {
    const rect = toast.getBoundingClientRect();
    const w = rect.width || 200;
    const h = rect.height || 40;
    const x = Math.min(Math.max(lastMouseX + 18, 12), window.innerWidth - w - 12);
    const y = Math.min(Math.max(lastMouseY - h / 2, 12), window.innerHeight - h - 12);
    toast.style.left = x + 'px';
    toast.style.top = y + 'px';
    toast.style.bottom = 'auto';
    toast.style.transform = 'none';
  } else {
    toast.style.left = '';
    toast.style.top = '';
    toast.style.bottom = '';
    toast.style.transform = '';
  }
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), TOAST_MS);
}

// 좌측 패널 항목 호버 설명(2026-08-24, 사용자 지시 - "이 곳에 표시되는 모든
//  항목에 마우스를 올리면 설명이 뜨고 마우스를 따라다니게 해줘. 마우스가
//  벗어나면 다시 사라지게 해줘") - 재산/건강/가족/지인/재능/취미 칩과 스탯 바는
// renderXXX가 innerHTML로 매번 통째로 새로 그려서 개별 엘리먼트에 리스너를
// 붙이면 재렌더링마다 다시 붙여야 한다. 대신 안 바뀌는 부모(gameLeftPage) 하나에
//  위임(delegation)해서, data-tooltip 속성이 있는 엘리먼트 위에서만 반응하게
// 한다 - 렌더 함수는 그 속성만 채워주면 되고 리스너를 신경 쓸 필요가 없다.
const hoverTooltipEl = document.getElementById('hoverTooltip');
let hoverTooltipTarget = null;
function positionHoverTooltip(x, y) {
  const rect = hoverTooltipEl.getBoundingClientRect();
  const w = rect.width || 160;
  const h = rect.height || 30;
  const px = Math.min(Math.max(x + 16, 8), window.innerWidth - w - 8);
  const py = Math.min(Math.max(y + 16, 8), window.innerHeight - h - 8);
  hoverTooltipEl.style.left = px + 'px';
  hoverTooltipEl.style.top = py + 'px';
}
function hideHoverTooltip() {
  hoverTooltipTarget = null;
  hoverTooltipEl.classList.remove('show');
}
function setupHoverTooltips(root) {
  if (!root) return;
  root.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[data-tooltip]');
    if (!el || el === hoverTooltipTarget) return;
    hoverTooltipTarget = el;
    hoverTooltipEl.textContent = el.dataset.tooltip;
    hoverTooltipEl.classList.add('show');
    positionHoverTooltip(e.clientX, e.clientY);
  });
  root.addEventListener('mousemove', (e) => {
    if (!hoverTooltipTarget) return;
    positionHoverTooltip(e.clientX, e.clientY);
  });
  root.addEventListener('mouseout', (e) => {
    if (!hoverTooltipTarget) return;
    // relatedTarget이 여전히 같은 데이터-툴팁 엘리먼트 안이면(자식 태그 사이
    // 이동 등) 유지하고, 완전히 벗어났을 때만 숨긴다.
    if (e.relatedTarget && hoverTooltipTarget.contains(e.relatedTarget)) return;
    hideHoverTooltip();
  });
}
setupHoverTooltips(document.getElementById('gameLeftPage'));
// 주식 매수 선택지의 현금 부족 안내(2026-08-31)도 같은 호버 툴팁을 쓰는데
// choiceList는 gameLeftPage 밖(gameRightPage)에 있어 위 등록만으로는 안 잡힌다
// - 둘을 공통으로 포함하는 gameSection에 별도로 한 번 더 등록.
setupHoverTooltips(document.getElementById('gameSection'));

//  ------------------------------------------------------------
// 방송 콘텐츠 백로그 3번째 항목: 복권 1등·2등 대박 축하 이펙트
//  (2026-08-17). 서버가 prizeTable로 등수를 뽑았을 때만 응답에
//  prizeLabel('1등'~'꽝')을 실어주므로, 그 값만 보고 판단한다(딜타 크기로
// 추측하지 않음 - index.js의 resolvedLabel 참고).
// ------------------------------------------------------------
const confettiCanvas = document.getElementById('confettiCanvas');
const confettiCtx = confettiCanvas.getContext('2d');
const CONFETTI_COLORS = ['#d4a24c', '#7ea987', '#cd7256', '#c97ab0', '#6f93c9'];

function burstConfetti() {
  if (REDUCE_MOTION) return;
  confettiCanvas.width = window.innerWidth;
  confettiCanvas.height = window.innerHeight;
  confettiCanvas.classList.remove('hidden');

  const particles = [];
  const count = 140;
  for (let i = 0; i < count; i++) {
    particles.push({
      x: Math.random() * confettiCanvas.width,
      y: -20 - Math.random() * confettiCanvas.height * 0.4,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 10,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      vy: 2.5 + Math.random() * 3.5,
      vx: (Math.random() - 0.5) * 2.5,
      rotation: Math.random() * 360,
      vr: (Math.random() - 0.5) * 12
    });
  }

  const durationMs = 2600;
  const startedAt = performance.now();
  function frame(now) {
    const elapsed = now - startedAt;
    confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.rotation += p.vr;
      confettiCtx.save();
      confettiCtx.translate(p.x, p.y);
      confettiCtx.rotate((p.rotation * Math.PI) / 180);
      confettiCtx.fillStyle = p.color;
      confettiCtx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      confettiCtx.restore();
    });
    if (elapsed < durationMs) {
      requestAnimationFrame(frame);
    } else {
      confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
      confettiCanvas.classList.add('hidden');
    }
  }
  requestAnimationFrame(frame);
}

//  Web Audio API로 즉석에서 합성한 짧은 팡파르 - 외부 오디오 파일을 쓰지
// 않기 위한 선택(저작권 확인 불필요). 브라우저 자동재생 정책상 사용자
// 클릭(선택지 클릭) 이후 호출되는 경로에서만 쓰므로 문제없다.
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function playTone(ctx, freq, startTime, duration, gainPeak) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration);
}
function playJackpotFanfare() {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.50]; // C5-E5-G5-C6 상승 아르페지오
  const now = ctx.currentTime;
  notes.forEach((freq, i) => playTone(ctx, freq, now + i * 0.11, 0.5, 0.12));
}

//  prizeLabel이 1등/2등일 때만 자축 이펙트를 튼다(3~5등·꽝은 평소 결과
//  박스 톤 차별화만으로 충분 - 매번 컨페티가 뜨면 오히려 특별함이 옅어짐).
function celebrateIfJackpot(prizeLabel) {
  if (prizeLabel !== '1등' && prizeLabel !== '2등') return;
  burstConfetti();
  playJackpotFanfare();
}

//  ------------------------------------------------------------
// 방송 콘텐츠 백로그 4번째 항목: 즉시 사망 엔딩 5종(collapse·bankruptcy·
// obscurity·despair·isolation - INSTANT_ENDING_BUILDERS 참고) 진입 시
//  위기 이펙트(2026-08-17). 이 5개 id는 game-data.js의 build*Ending()이
//  고정으로 반환하는 값이라 서버 응답을 더 손댈 필요 없이 ending.id만
//  보고 판단 가능.
// ------------------------------------------------------------
const INSTANT_ENDING_IDS = ['collapse', 'bankruptcy', 'obscurity', 'despair', 'isolation'];
const crisisFlashEl = document.getElementById('crisisFlash');
const wrapEl = document.querySelector('.wrap');

function playCrisisWarning() {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  //  낮은 음 두 번 - 경고음 느낌의 하강 톤
  playTone(ctx, 220, now, 0.35, 0.14);
  playTone(ctx, 164.81, now + 0.22, 0.45, 0.14);
}

function triggerCrisisEffect() {
  playCrisisWarning();
  if (REDUCE_MOTION) {
    // 흔들림은 생략해도 붉은 플래시는 짧게 한 번만 보여준다(모션 없이도
    // "위기" 신호는 필요).
    crisisFlashEl.classList.remove('hidden');
    requestAnimationFrame(() => crisisFlashEl.classList.add('active'));
    setTimeout(() => { crisisFlashEl.classList.remove('active'); setTimeout(() => crisisFlashEl.classList.add('hidden'), 150); }, 300);
    return;
  }
  wrapEl.classList.remove('crisis-shake');
  void wrapEl.offsetWidth;
  wrapEl.classList.add('crisis-shake');
  crisisFlashEl.classList.remove('hidden');
  requestAnimationFrame(() => crisisFlashEl.classList.add('active'));
  setTimeout(() => crisisFlashEl.classList.remove('active'), 180);
  setTimeout(() => crisisFlashEl.classList.add('hidden'), 400);
  setTimeout(() => wrapEl.classList.remove('crisis-shake'), 650);
}

let pendingNextStage = null;

//  관리자 전용 자동진행(2026-08-31, 사용자 지시 - "관리자 uid일때 자동진행
// 토글 버튼이 보이고, 켜면 0~100세까지 자동으로 진행되는걸 지켜볼수 있게
// 해줘. 진행속도 조절 가능하게 해줘. 속도는 최소 5초~최대 60초로 해줘.")
//
// 관리자가 화면 앞에서 진행 상황을 보는 기능이라 서버 함수나 별도 RTDB
//  설정 없이 이미 있는 submitChoice/rollDice를 일정 간격으로 자동 호출한다.
//
// pickChoice/rollDice는 실패 시 alert()로 사용자에게 알리고 조용히 멈추는
//  구조(화면 앞의 사람이 다시 누르는 걸 전제)라, 자동진행 루프는 "다음 상태로
// 넘어갔는지"를 별도로 감지해야 한다. renderStage/applyOutcome/showEnding
// 세 곳에 한 줄씩 이벤트 훅을 심어(autoPlayEmit) 언제 다음 턴을 진행해도
// 안전한지 이벤트 기반으로 판단한다 - FADE_MS 같은 타이밍 상수를 추측해서
// setTimeout으로 흉내 내면 트랜지션 시간이 바뀔 때마다 같이 깨지기 쉽다.
let autoPlayEnabled = false;
let autoPlaySpeedSec = 15;
//  결과 문구를 읽을 최소 시간(2026-09-01, 사용자 지시) - 속도 슬라이더(다음
// "턴"까지의 간격)와는 별개로, 선택 직후 뜨는 결과 문구를 다음으로 넘기기
//  전에 최소 이만큼은 화면에 붙잡아둔다.
const AUTO_PLAY_RESULT_READ_MS = 2000;
let autoPlayRunning = false;
let autoPlayTimerHandle = null;
let currentStageForAutoPlay = null;
let autoPlayPreferredRouteId = '';
let autoPlayRestartOnEnding = false;
const autoPlayWaiters = { outcome: [], ending: [], stage: [] };

// 선호 직업 목록(2026-09-01, 사용자 지시) - 도감에 이미 쓰고 있는 ROUTES_META를
//  그대로 재사용한다(새 목록을 따로 관리하면 나중에 루트가 추가될 때마다
// 둘 다 갱신해야 하는 번거로움이 생김). prison/red-handed/vehicle-thief/
// romance는 "노려서 가는 진로"가 아니라 일탈의 결과·관계 상태라 선택지에서
//  뺀다.
const AUTO_PLAY_ROUTE_EXCLUDE_IDS = ['prison', 'red-handed', 'vehicle-thief', 'romance'];
if (autoPlayRouteSelect) {
  ROUTES_META.filter((r) => !AUTO_PLAY_ROUTE_EXCLUDE_IDS.includes(r.id)).forEach((r) => {
    const opt = document.createElement('option');
    opt.value = r.id;
    opt.textContent = r.title;
    autoPlayRouteSelect.appendChild(opt);
  });
}

function autoPlayEmit(type) {
  const list = autoPlayWaiters[type];
  autoPlayWaiters[type] = [];
  list.forEach((fn) => fn());
}

function autoPlayWaitFor(types, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      resolve(result);
    };
    types.forEach((t) => autoPlayWaiters[t].push(() => finish(t)));
    setTimeout(() => finish('timeout'), timeoutMs);
  });
}

function renderAdminAutoPlayVisibility() {
  if (!adminAutoPlayPanel) return;
  adminAutoPlayPanel.classList.toggle('hidden', !isAdminUser);
  //  관리자가 아니게 되거나 판정이 늦게 뒤집힌 경우를 대비해, 패널이 숨겨지면
  // 자동진행도 같이 끈다.
  if (!isAdminUser && autoPlayEnabled) setAutoPlayEnabled(false);
}

function setAutoPlayEnabled(on) {
  autoPlayEnabled = on;
  if (autoPlayToggle) autoPlayToggle.checked = on;
  if (autoPlaySpeedRow) autoPlaySpeedRow.classList.toggle('hidden', !on);
  if (autoPlayRouteRow) autoPlayRouteRow.classList.toggle('hidden', !on);
  if (autoPlayRestartRow) autoPlayRestartRow.classList.toggle('hidden', !on);
  clearTimeout(autoPlayTimerHandle);
  if (on) scheduleAutoPlayTick(0);
}

function scheduleAutoPlayTick(delayMs) {
  clearTimeout(autoPlayTimerHandle);
  autoPlayTimerHandle = setTimeout(autoPlayTick, delayMs != null ? delayMs : autoPlaySpeedSec * 1000);
}

// 선호 직업(2026-09-01) - startsRouteId/setsOccupationId는 wantAdminHints를
//  실어 보낼 때만 서버가 얹어준다(functions/index.js의 publicStage 참고).
//  우선순위: (1) 이미 선호 루트에 있는데 승진(직업 변경) 선택지가 보이면
//  사다리를 놓치지 않게 최우선 선택 (2) 선호 루트로 진입하는 선택지가 보이면
// 최우선 선택 (3) 이미 선호 루트에 있다면 다른 루트로 갈아타는 선택지는
// 후보에서 제외 (4) 그 외엔 기존과 동일하게 균등 랜덤.
function pickAutoPlayChoice(stage) {
  const affordable = stage.choices.filter((c) => {
    if (c.opensPropertySaleModal || c.opensInterestInvestmentSaleModal) return false;
    if (!c.requiresStockPurchase) return true;
    const age = parseInt(stage.ageRange, 10);
    return lastKnownCashHoldings >= stockInvestmentCostWon(age);
  });
  let pool = affordable.length ? affordable : stage.choices.filter((c) => !c.opensPropertySaleModal && !c.opensInterestInvestmentSaleModal);

  if (autoPlayPreferredRouteId) {
    const inPreferredRoute = lastKnownRouteId === autoPlayPreferredRouteId;
    if (inPreferredRoute) {
      const promo = pool.find((c) => c.setsOccupationId);
      if (promo) return promo;
    }
    const entry = pool.find((c) => c.startsRouteId === autoPlayPreferredRouteId);
    if (entry) return entry;
    if (inPreferredRoute) {
      const safe = pool.filter((c) => !c.startsRouteId || c.startsRouteId === autoPlayPreferredRouteId);
      if (safe.length) pool = safe;
    }
  }

  return pool[Math.floor(Math.random() * pool.length)];
}

// 엔딩 도달 시 재시작(2026-09-01) - restartBtn(엔딩 화면의 "새 인생 시작하기")은
// window.location.reload()라 자동진행 상태가 전부 날아간다. 대신 startBtn
// 클릭 핸들러와 같은 절차(startPlaythroughFn → 화면 갱신 → renderStage)를
//  endingSection 기준으로 다시 밟아, 페이지를 새로고침하지 않고도 다음 생으로
//  넘어간다. 이름은 매번 allStocks에서 무작위로 골라 다양한 인생을 본다.
async function autoPlayStartFreshLife() {
  const pick = allStocks.length ? allStocks[Math.floor(Math.random() * allStocks.length)] : null;
  const streamerName = pick ? pick.name : '자동진행';
  const streamerId = pick ? pick.id : null;
  try {
    const res = await startPlaythroughFn({ streamerName, streamerId, multiplayerEnabled: false });
    await fadeOut([endingSection]);
    renderStatBars(statBars, res.data.stats);
    renderAssets(res.data.assets, res.data.stage && res.data.stage.ageRange);
    renderCashHoldings(cashHoldingsEl, res.data.cashHoldings);
    renderHealthConditions(res.data.healthConditions);
    renderFamilyMembers(res.data.familyMembers);
    renderAcquaintances(res.data.acquaintances);
    renderCurrentOccupation(res.data.currentOccupation);
    renderCurrentLocation(res.data.currentLocation);
    renderTalents(res.data.talents);
    renderHobbies(res.data.hobbies);
    renderStage(res.data.stage);
    initAchievementBaseline(res.data);
    lastKnownRouteId = res.data.currentRoute ? res.data.currentRoute.id : null;
    initRouteTheme(res.data.currentRoute);
    enterHostMode();
    await fadeIn([gameSection, worldStatePanel]);
    return true;
  } catch (e) {
    console.error('자동진행 재시작 실패:', e);
    showToast('⚠️ 자동진행 재시작에 실패했어요');
    return false;
  }
}

async function autoPlayTick() {
  if (!autoPlayEnabled || autoPlayRunning) return;
  const stage = currentStageForAutoPlay;
  if (!stage) {
    // 아직 게임이 시작 전이거나 화면 전환 중 - 잠깐 뒤 다시 확인.
    scheduleAutoPlayTick(1000);
    return;
  }
  autoPlayRunning = true;
  const outcomePromise = autoPlayWaitFor(['outcome', 'ending'], 20000);
  if (stage.random) {
    rollDice({ wantAdminHints: true });
  } else {
    const choice = pickAutoPlayChoice(stage);
    const extra = { wantAdminHints: true };
    if (choice.requiresStockPurchase && allStocks.length) {
      const stock = allStocks[Math.floor(Math.random() * allStocks.length)];
      extra.stockId = stock.id;
      extra.stockName = stock.name;
    }
    const submitted = await pickChoice(choice.id, extra);
    //  현금 부족 등으로 선택이 아예 거부된 경우(2026-09-02, 사용자 지시 -
    //  "현금부족 등 선택지 결정을 못한 경우가 발생하면 1초후 다시 랜덤선택")
    //  - pickChoice가 이미 토스트로 알렸고 outcomePromise는 이 시도에 대해선
    // 영영 안 풀리니(응답이 없어 20초 타임아웃으로 자동진행이 아예 꺼지던
    // 문제), 여기서 조기 리턴해 1초 뒤 새로 랜덤 선택을 다시 시도한다.
    // outcomePromise는 그냥 버려둔다 - 아무도 기다리지 않으므로 나중에
    // 타임아웃돼도 무해하다.
    if (!submitted) {
      autoPlayRunning = false;
      if (autoPlayEnabled) scheduleAutoPlayTick(1000);
      return;
    }
  }
  const outcome = await outcomePromise;
  if (!autoPlayEnabled) { autoPlayRunning = false; return; }

  if (outcome === 'timeout') {
    autoPlayRunning = false;
    showToast('⏱ 자동진행 응답이 지연돼 중단했어요');
    setAutoPlayEnabled(false);
    return;
  }
  if (outcome === 'ending') {
    autoPlayRunning = false;
    if (autoPlayRestartOnEnding) {
      const ok = await autoPlayStartFreshLife();
      if (!ok) { setAutoPlayEnabled(false); return; }
      if (autoPlayEnabled) scheduleAutoPlayTick();
    } else {
      setAutoPlayEnabled(false);
    }
    return;
  }
  //  outcome === 'outcome' - applyOutcome이 끝나 결과 문구가 막 떠서 아직
  // 아무도 안 읽은 상태. 곧바로 다음으로 넘기면 결과를 읽을 새도 없이
  //  지나가 버리니(2026-09-01, 사용자 지시 - "결과문구가 나오고 바로
  //  다음버튼을 눌러 스킵하는거같은데 2초정도 여유를 둬서 결과문구를
  // 읽을수있게") 속도 슬라이더와 별개로 고정 2초를 기다린다.
  await new Promise((resolve) => setTimeout(resolve, AUTO_PLAY_RESULT_READ_MS));
  if (!autoPlayEnabled) { autoPlayRunning = false; return; }
  // 사람이 누르는 것과 똑같이 nextBtn을 클릭해서 넘어간다(멀티플레이 미러
  //  갱신 등 그 클릭 핸들러의 다른 부수효과까지 그대로 탄다).
  const stageReadyPromise = autoPlayWaitFor(['stage'], 10000);
  nextBtn.click();
  await stageReadyPromise;
  autoPlayRunning = false;
  if (autoPlayEnabled) scheduleAutoPlayTick();
}

if (autoPlayToggle) {
  autoPlayToggle.addEventListener('change', () => setAutoPlayEnabled(autoPlayToggle.checked));
}
if (autoPlaySpeedSlider) {
  autoPlaySpeedSlider.addEventListener('input', () => {
    autoPlaySpeedSec = parseInt(autoPlaySpeedSlider.value, 10);
    autoPlaySpeedLabel.textContent = autoPlaySpeedSec + '초/턴';
  });
}
if (autoPlayRouteSelect) {
  autoPlayRouteSelect.addEventListener('change', () => {
    autoPlayPreferredRouteId = autoPlayRouteSelect.value;
  });
}
if (autoPlayRestartCheckbox) {
  autoPlayRestartCheckbox.addEventListener('change', () => {
    autoPlayRestartOnEnding = autoPlayRestartCheckbox.checked;
  });
}

const STAT_LABELS = { wealth: '재산', fame: '인기', happiness: '행복', health: '건강', relationship: '관계' };
const STAT_COLORS = { wealth: 'var(--gold)', fame: 'var(--coral)', happiness: 'var(--rose)', health: 'var(--sage)', relationship: 'var(--sky)' };
// 스탯 호버 설명(2026-08-24) - 각 스탯이 0이 됐을 때 어떤 즉시 사망 엔딩으로
// 이어지는지(INSTANT_ENDING_BUILDERS, functions/index.js 참고)까지 같이 알려준다.
const STAT_TOOLTIPS = {
  wealth: '재산 — 보유 자산과 소득 수준. 0이 되면 파산으로 삶이 끝나요.',
  fame: '인기 — 대중적 인지도와 화제성. 0이 되면 잊혀진 삶으로 삶이 끝나요.',
  happiness: '행복 — 삶에 대한 만족도. 0이 되면 절망으로 삶이 끝나요.',
  health: '건강 — 신체·정신 건강 상태. 0이 되면 건강 붕괴로 삶이 끝나요.',
  relationship: '관계 — 가족·지인과의 유대감. 0이 되면 고립으로 삶이 끝나요.'
};

function renderStatBars(el, stats) {
  el.innerHTML = '';
  Object.keys(STAT_LABELS).forEach((key) => {
    const row = document.createElement('div');
    row.className = 'stat-bar-row';
    row.dataset.stat = key;
    row.dataset.tooltip = STAT_TOOLTIPS[key];
    row.innerHTML =
      '<span class="stat-bar-label">' + STAT_LABELS[key] + '</span>' +
      '<span class="stat-bar-track"><span class="stat-bar-fill" style="width:' + (stats[key] || 0) + '%; background:' + STAT_COLORS[key] + ';"></span></span>' +
      '<span class="stat-bar-val">' + (stats[key] || 0) + '</span>';
    el.appendChild(row);
  });
}

// 스탯 변화 강조 - |delta|가 큰(기본 5 이상) 스탯만 막대에 잠깐 글로우를
// 준다(2026-08-17, 방송 콘텐츠 백로그 2번째 항목 - "+1이든 +25든 똑같이
// 부드럽게 바뀌기만 해서 큰 사건이라는 느낌이 안 남"). renderStatBars() 직후
// 호출해야 한다 - renderStatBars가 innerHTML을 통째로 새로 그리기 때문에
//  애니메이션 클래스는 항상 그다음에 얹는다.
const STAT_PULSE_THRESHOLD = 5;
function flashStatChanges(el, deltas) {
  if (!deltas) return;
  Object.keys(deltas).forEach((key) => {
    const delta = deltas[key];
    if (Math.abs(delta) < STAT_PULSE_THRESHOLD) return;
    const fill = el.querySelector('.stat-bar-row[data-stat="' + key + '"] .stat-bar-fill');
    if (!fill) return;
    fill.classList.add(delta > 0 ? 'pulse-positive' : 'pulse-negative');
  });
}

const assetsEl = document.getElementById('assets');
const endingAssetsEl = document.getElementById('endingAssets');
const cashHoldingsEl = document.getElementById('cashHoldings');
const endingCashHoldingsEl = document.getElementById('endingCashHoldings');

// ------------------------------------------------------------
//  인생 종합 점수 선그래프(2026-08-18, 사용자 지시 - "엔딩에 도달했을때 인생
//  종합 점수를 선그래프로 볼수있는 기능을 추가하고 싶어"). 서버가 choiceLog
// 각 항목에 그 선택 직후의 다섯 스탯 스냅샷을 실어 choiceHistory로 내려주면
// (functions/index.js buildChoiceHistory), 그 다섯 스탯의 평균을 "종합
//  점수"(0~100)로 계산해 나이순으로 이은 선그래프를 그린다. 차트 라이브러리
// 없이(번들러 없는 정적 HTML 원칙) Canvas 2D로 직접 그린다.
// ------------------------------------------------------------
const scoreChartEl = document.getElementById('scoreChart');
const scoreChartSummaryEl = document.getElementById('scoreChartSummary');

function parseAgeFromRange(ageRange) {
  const n = parseInt(ageRange, 10);
  return Number.isFinite(n) ? n : 0;
}
function compositeScore(stats) {
  const keys = ['wealth', 'fame', 'happiness', 'health', 'relationship'];
  const sum = keys.reduce((acc, k) => acc + (stats[k] || 0), 0);
  return sum / keys.length;
}

function renderScoreChart(canvas, summaryEl, choiceHistory) {
  const points = (choiceHistory || [])
    .filter((h) => h.stats)
    .map((h) => ({ age: parseAgeFromRange(h.ageRange), score: compositeScore(h.stats) }));

  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const cssWidth = canvas.clientWidth || canvas.parentElement.clientWidth || 300;
  const cssHeight = canvas.clientHeight || 160;
  canvas.width = cssWidth * dpr;
  canvas.height = cssHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const style = getComputedStyle(document.documentElement);
  const gold = style.getPropertyValue('--gold').trim() || '#d4a24c';
  const line = style.getPropertyValue('--line').trim() || '#362f23';
  const textFaint = style.getPropertyValue('--text-faint').trim() || '#6e6552';

  if (points.length < 2) {
    summaryEl.textContent = points.length ? '아직 그래프로 보여주기엔 선택 기록이 부족해요.' : '';
    ctx.fillStyle = textFaint;
    ctx.font = '12.5px -apple-system, sans-serif';
    ctx.fillText('점수 추이를 그리기엔 기록이 너무 짧아요.', 8, cssHeight / 2);
    return;
  }

  const padL = 28, padR = 8, padT = 10, padB = 20;
  const plotW = cssWidth - padL - padR;
  const plotH = cssHeight - padT - padB;
  const minAge = points[0].age;
  const maxAge = points[points.length - 1].age;
  const ageSpan = Math.max(1, maxAge - minAge);
  const xFor = (age) => padL + ((age - minAge) / ageSpan) * plotW;

  //  Y축 자동 확대(2026-09-08, 사용자 지시 "인생그래프의 변동폭도 크게
  //  그려줘") - compositeScore가 5개 스탯 평균이라 개별 스탯보다도 변동폭이
  //  더 눌린다(각자 따로 출렁여도 평균 내면 서로 상쇄). 실제 값은 하나도
  // 안 건드리고, 고정 0~100 축 대신 "이 판에서 실제로 나온 최고~최저 점수"
  // 구간만 세로로 꽉 채워서 그린다 - 같은 데이터라도 축소된 범위에 맞춰
  //  그리면 진짜로 출렁인 굴곡이 훨씬 커 보인다(수치 왜곡 없이 순수 시각화
  //  확대). 거의 안 움직인 판(범위가 아주 좁음)은 5점 미만 스케일로 확대하면
  //  그냥 노이즈처럼 지그재그로 보이므로 최소 폭 10점을 보장한다.
  let rawMin = points[0].score, rawMax = points[0].score;
  points.forEach((p) => {
    if (p.score < rawMin) rawMin = p.score;
    if (p.score > rawMax) rawMax = p.score;
  });
  const MIN_SPAN = 10;
  let span = Math.max(rawMax - rawMin, MIN_SPAN);
  let axisMin = (rawMin + rawMax) / 2 - span / 2;
  let axisMax = (rawMin + rawMax) / 2 + span / 2;
  // 여유 없이 딱 붙여 그리면 최고/최저 점 위쪽·아래쪽이 축 끝에 잘려 보이므로
  //  위아래 10%씩 숨쉴 틈을 더한 뒤 0~100 경계 밖으로는 못 나가게 자른다.
  const breathing = span * 0.1;
  axisMin = Math.max(0, axisMin - breathing);
  axisMax = Math.min(100, axisMax + breathing);
  const axisSpan = Math.max(1, axisMax - axisMin);
  const yFor = (score) => padT + (1 - (score - axisMin) / axisSpan) * plotH;

  // 가로 기준선 - 고정 5구간 대신 이번 축 범위(axisMin~axisMax)를 5등분해서 표시
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.fillStyle = textFaint;
  ctx.font = '10.5px -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = axisMin + (axisSpan * i) / 4;
    const y = yFor(v);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillText(String(Math.round(v)), 2, y);
  }

  // 나이 축 라벨(시작/끝 나이만 - 좁은 패널에 촘촘히 다 넣으면 안 읽힘)
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(minAge + '세', padL, cssHeight - 4);
  const endLabel = maxAge + '세';
  ctx.fillText(endLabel, padL + plotW - ctx.measureText(endLabel).width, cssHeight - 4);

  //  선 아래 옅은 채움
  ctx.beginPath();
  ctx.moveTo(xFor(points[0].age), yFor(points[0].score));
  points.forEach((p) => ctx.lineTo(xFor(p.age), yFor(p.score)));
  ctx.lineTo(xFor(points[points.length - 1].age), padT + plotH);
  ctx.lineTo(xFor(points[0].age), padT + plotH);
  ctx.closePath();
  ctx.fillStyle = mixGoldAlpha(gold, 0.14);
  ctx.fill();

  // 점수 선
  ctx.beginPath();
  points.forEach((p, i) => {
    const x = xFor(p.age), y = yFor(p.score);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 각 선택 지점 점 찍기
  ctx.fillStyle = gold;
  points.forEach((p) => {
    ctx.beginPath();
    ctx.arc(xFor(p.age), yFor(p.score), 2.2, 0, Math.PI * 2);
    ctx.fill();
  });

  // 요약 문구 - 최고점/최저점을 나이와 함께
  let peak = points[0], trough = points[0];
  points.forEach((p) => {
    if (p.score > peak.score) peak = p;
    if (p.score < trough.score) trough = p;
  });
  const finalScore = Math.round(points[points.length - 1].score);
  summaryEl.textContent = '최종 ' + finalScore + '점 · 최고 ' + Math.round(peak.score) + '점(' + peak.age + '세) · 최저 ' +
    Math.round(trough.score) + '점(' + trough.age + '세)';
}

//  canvas 2D API는 color-mix()를 못 받아서, "gold를 옅게 깐 채움색"만 간단히
// rgba로 근사한다(정확한 색 변환보다 "옅게 보이는지"가 중요한 배경 채움이라
//  이 정도 근사로 충분).
function mixGoldAlpha(hex, alpha) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 'rgba(212,162,76,' + alpha + ')';
  const num = parseInt(m[1], 16);
  const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

// 보유 현금자산(원 단위) - 서버(cashUnitForAge)가 wealth delta를 나이대별
// 원화로 환산해 누적한 값을 그대로 만원 단위로 표시만 한다. 재산 상세
// 패널 최상단, 자산 목록(assets-list)보다 위에 둔다(2026-08-17, 사용자
// 지시 - "재산 중에 보유 현금자산도 추가").
function formatCashHoldings(won) {
  const manwon = Math.round((won || 0) / 10000);
  return '💰 보유 현금 ' + manwon.toLocaleString('ko-KR') + '만원';
}
let lastKnownCashHoldings = 0;
function renderCashHoldings(el, won) {
  lastKnownCashHoldings = won || 0;
  el.textContent = formatCashHoldings(won);
}

//  주식 매수 선택 불가 처리(2026-08-31, 사용자 지시 - "주식 매수에 필요한 비용을
// 1천만원으로 수정하고, 부족하면 선택이 안되게 해줘") - functions/index.js의
//  cashUnitForAge/INVESTMENT_PRINCIPAL_WON과 반드시 같은 값 유지. 서버도 최종
// 검증은 하지만(요청 위변조 방어), 여기서는 애초에 못 고르게 막아 헛클릭을
//  줄인다. 어느 종목을 고르든 비용은 나이에만 좌우돼 종목 선택 전에도
// 계산 가능하다.
const STOCK_INVESTMENT_PRINCIPAL_WON = 10000000;
function cashUnitForAgeClient(age) {
  if (age < 10) return 10000;
  if (age < 20) return 30000;
  if (age < 30) return 8250000;
  if (age < 50) return 13500000;
  if (age < 65) return 13000000;
  return 5200000;
}
function stockInvestmentCostWon(age) {
  const unit = cashUnitForAgeClient(age);
  return Math.round(STOCK_INVESTMENT_PRINCIPAL_WON / unit) * unit;
}

// 재산 목록("현재 재산 상세") - 선택지가 addAsset/removeAsset을 붙이면 서버가
//  갱신해서 내려주는 assets를 그대로 표시만 한다(건강/가족 상세와 동일 패턴).
//  container를 받아서 진행 화면(#assets)과 엔딩 화면(#endingAssets) 양쪽에
// 재사용한다.
// 재산 자산 종류(2026-08-24, 호버 설명용) - functions/game-data.js의
//  addAsset.type과 그대로 대응(realestate/movable/cash/insurance/vehicle).
const ASSET_TYPE_LABELS = {
  realestate: '🏠 부동산',
  movable: '📦 동산',
  cash: '💵 현금성',
  insurance: '🛡️ 보험',
  vehicle: '🚗 차량',
  stock: '📈 주식',
  'hardware-tool': '🔨 연장',
  'diy-craft': '🪵 손수 만든 물건'
};
//  임대사업 연소득(2026-08-31, 사용자 지시 - "오피스텔 자산 위에 마우스
//  올리면 연소득 얼마짜리인지 알게 해줘") - functions/index.js의
// RENTAL_INCOME_BY_ASSET_ID와 반드시 같은 값 유지.
const RENTAL_INCOME_BY_ASSET_ID = { 'commercial-unit': 5000000, 'studio-unit': 3000000 };
// 보험료 연간 지출(2026-08-31, 사용자 지시 - "보험 자산도 연간 얼마 지출인지
// 표시되게 해줘") - functions/index.js의 INSURANCE_PREMIUM_WON과 반드시
// 같은 값 유지.
const INSURANCE_PREMIUM_WON = 2000000;
// currentAge(2026-08-28, 56장 D항 - 주식 자산 전용)를 옵션으로 받는다 - 절대
//  나이가 5의 배수일 때만 주식 뱃지를 클릭 가능하게(매도 모달 오픈) 만들어야
//  해서, 이 함수가 "지금 몇 살인지"를 알아야 한다. 다른 자산 종류는 그대로
// textContent만 쓰던 예전 동작 그대로다.
function renderAssetsInto(container, assets, currentAge) {
  container.innerHTML = '';
  if (!assets || !assets.length) {
    const empty = document.createElement('span');
    empty.className = 'asset-empty';
    empty.textContent = '아직 소유한 재산 없음';
    container.appendChild(empty);
    return;
  }
  assets.forEach((asset) => {
    const chip = document.createElement('span');
    chip.className = 'asset-chip';
    if (asset.type === 'stock') {
      const price = typeof asset.currentPrice === 'number' ? asset.currentPrice : asset.buyPrice;
      const up = price >= asset.buyPrice;
      chip.classList.add('stock');
      chip.innerHTML = escapeHtml(asset.label) + ' <span class="asset-chip-delta ' + (up ? 'up' : 'down') + '">' + (up ? '▲' : '▼') + '</span>';
      let tooltip = asset.label + ' — 매수가 ' + asset.buyPrice.toLocaleString() + '원 · 현재가 ' + price.toLocaleString() + '원';
      if (typeof currentAge === 'number' && currentAge % 5 === 0) {
        chip.classList.add('clickable');
        chip.addEventListener('click', () => openSellStockModal(asset));
        tooltip += ' (클릭해서 매도 가능)';
      } else if (typeof currentAge === 'number') {
        const nextSellableAge = currentAge - (currentAge % 5) + 5;
        tooltip += ' · ' + nextSellableAge + '세부터 매도 가능(5세 단위)';
      }
      chip.dataset.tooltip = tooltip;
    } else if (asset.type === 'realestate' && String(asset.id).startsWith('investment-property-')) {
      const price = Number(asset.currentPrice) || Number(asset.buyPrice) || 100000000;
      const buyPrice = Number(asset.buyPrice) || 100000000;
      const up = price >= buyPrice;
      chip.innerHTML = escapeHtml(asset.label) + ' <span class="asset-chip-delta ' + (up ? 'up' : 'down') + '">' + (up ? '▲' : '▼') + '</span>';
      chip.dataset.tooltip = asset.label + ' — 매입가 ' + buyPrice.toLocaleString() + '원 · 현재가 ' + price.toLocaleString() + '원';
    } else if (asset.stolen) {
      //  도난 차량 신고(2026-08-30, 60장, 사용자 지시 - "피해자는 '차(절도
      //  당함)' 자산을 클릭해 경찰에 신고 가능") - 별도 모달 없이 확인창 +
      //  즉시 호출로 처리. 성공/실패 모두 renderAssets를 다시 호출해
      // 라벨(원상복구 또는 그대로)이 바로 반영되게 한다.
      chip.classList.add('stolen', 'clickable');
      chip.textContent = asset.label;
      chip.dataset.tooltip = asset.label + ' — 클릭해서 경찰에 신고(연 1회, 회수 확률은 그 해 치안 상황에 따라 다름)';
      chip.addEventListener('click', () => reportStolenVehicle());
    } else if (RENTAL_INCOME_BY_ASSET_ID[asset.id] !== undefined) {
      chip.textContent = asset.label;
      chip.dataset.tooltip = asset.label + ' — 연 ' + RENTAL_INCOME_BY_ASSET_ID[asset.id].toLocaleString() + '원 임대 수익 (매년 자동 지급)';
    } else if (asset.type === 'insurance') {
      chip.textContent = asset.label;
      chip.dataset.tooltip = asset.label + ' — 연 ' + INSURANCE_PREMIUM_WON.toLocaleString() + '원 보험료 자동 납입 (3년 연속 미납 시 계약 해지)';
    } else if (asset.type === 'diy-craft') {
      // DIY 완성품(63장 C항 4단계, 2026-09-02) - 주식과 달리 5의 배수 나이
      // 제한 없이 언제든 클릭해서 판매 가능(가격 변동이 없는 고정가 물건이라
      // "적절한 매도 시점" 개념 자체가 없음).
      chip.classList.add('clickable');
      chip.textContent = asset.label;
      chip.dataset.tooltip = asset.label + ' — 클릭해서 판매 가능';
      chip.addEventListener('click', () => openSellDiyModal(asset));
    } else {
      chip.textContent = asset.label;
      chip.dataset.tooltip = asset.label + ' — ' + (ASSET_TYPE_LABELS[asset.type] || '재산') + ' 자산';
    }
    container.appendChild(chip);
  });
}

async function reportStolenVehicle() {
  if (!confirm('도난당한 차량을 경찰에 신고할까요? (연 1회만 신고 가능)')) return;
  try {
    const res = localGame ? await runLocal('reportVehicle', {}) : await reportStolenVehicleFn();
    if (res.data.recovered) {
      showToast('🚓 차량을 되찾았어요!');
    } else {
      showToast('😞 아직 못 찾았어요 - 내년에 다시 신고할 수 있어요');
    }
    const snap = await get(ref(db, 'lifeGame/playthroughs/' + currentUser.uid + '/assets'));
    renderAssets(snap.exists() ? snap.val() : [], lastKnownAgeRange);
  } catch (e) {
    console.error('도난 신고 실패:', e);
    if (e.details && e.details.reason === 'already-reported-this-year') {
      showToast('📅 올해는 이미 신고했어요');
    } else {
      alert('신고를 처리하지 못했어요: ' + (e.message || e));
    }
  }
}
let lastKnownAgeRange = null;
function renderAssets(assets, ageRange) {
  if (ageRange) lastKnownAgeRange = ageRange;
  renderAssetsInto(assetsEl, assets, ageRange ? parseInt(ageRange, 10) : undefined);
}

const healthConditionsEl = document.getElementById('healthConditions');
const endingHealthConditionsEl = document.getElementById('endingHealthConditions');

//  renderStage()가 "지금 알츠하이머(causesChoiceFadeout)가 있는지" 알 수 있게
// 최신 healthConditions를 따로 기억해둔다 - applyOutcome()에서 다음 구간
//  데이터를 미리 받아도 실제 renderStage() 호출은 "다음" 버튼을 눌러 페이드
//  전환이 끝난 뒤에야 일어나므로, 그 사이에도 값이 남아있어야 한다.
let currentHealthConditions = [];

// 부상·질병 목록("현재 건강 상세") - 선택지가 addCondition/removeCondition을
// 붙이면 서버가 갱신해서 내려주는 healthConditions를 그대로 표시만 한다.
//  container를 받아서 진행 화면(#healthConditions)과 엔딩 화면
// (#endingHealthConditions) 양쪽에 재사용한다(2026-08-18, 사용자 지시 -
// 엔딩 화면에 "현재 건강 상세"가 안 보인다는 제보로 추가 - 원래는 재산·가족·
// 지인·직업 이력과 달리 건강 상세만 엔딩 화면용 패널이 없이 설계돼 있었다).
function renderHealthConditionsInto(container, conditions) {
  container.innerHTML = '';
  if (!conditions || !conditions.length) {
    const empty = document.createElement('span');
    empty.className = 'health-empty';
    empty.textContent = '특별한 건강 이슈 없음';
    container.appendChild(empty);
    return;
  }
  conditions.forEach((cond) => {
    const chip = document.createElement('span');
    chip.className = 'health-chip';
    chip.textContent = cond.label;
    const tags = [cond.mental ? '정신 건강 조건' : '신체 건강 조건'];
    if (cond.permanent) tags.push('완치 불가(영구 지속)');
    chip.dataset.tooltip = cond.label + ' — ' + tags.join(' · ');
    container.appendChild(chip);
  });
}
function renderHealthConditions(conditions) {
  currentHealthConditions = conditions || [];
  renderHealthConditionsInto(healthConditionsEl, conditions);
}

const familyMembersEl = document.getElementById('familyMembers');

// 가족 목록("현재 가족 상세") - 선택지가 addFamilyMembers/removeFamilyMembers를
// 붙이면 서버가 갱신해서 내려주는 familyMembers를 그대로 표시만 한다(건강 상세와
// 동일 패턴). container를 받아서 진행 화면(#familyMembers)과 엔딩 화면
//  (#endingFamilyMembers) 양쪽에 재사용한다.
// "OO세부터" 접미사(2026-08-24, 호버 설명용) - 가족/지인/재능/취미가 모두
//  sinceStageId(예: 'teen-14')를 갖고 있어서, 끝의 나이 숫자만 뽑아 공통으로
//  쓴다. 형식이 안 맞거나 없으면(옛 저장분 등) 빈 문자열로 조용히 생략.
function sinceAgeSuffix(stageId) {
  if (!stageId) return '';
  const m = /-(\d+)$/.exec(stageId);
  return m ? ' (' + m[1] + '세부터)' : '';
}
function renderFamilyMembersInto(container, members) {
  container.innerHTML = '';
  if (!members || !members.length) {
    const empty = document.createElement('span');
    empty.className = 'family-empty';
    empty.textContent = '아직 특별한 가족 구성원 없음';
    container.appendChild(empty);
    return;
  }
  members.forEach((member) => {
    const chip = document.createElement('span');
    chip.className = 'family-chip';
    chip.textContent = member.name ? member.label + ' · ' + member.name : member.label;
    chip.dataset.tooltip = '가족 — ' + member.label + sinceAgeSuffix(member.sinceStageId);
    container.appendChild(chip);
  });
}
function renderFamilyMembers(members) {
  renderFamilyMembersInto(familyMembersEl, members);
}

const acquaintancesEl = document.getElementById('acquaintances');

// 지인 목록("현재 지인 상세") - 가족 상세와 거의 같은 패턴이지만, 가족은 고정
// 역할명(label)만 보여주면 되는 반면 지인은 관계(label)와 실제 이름(name, 서버가
//  stocks 노드에서 무작위로 뽑아 내려줌)을 같이 보여준다.
function renderAcquaintancesInto(container, acquaintances) {
  container.innerHTML = '';
  if (!acquaintances || !acquaintances.length) {
    const empty = document.createElement('span');
    empty.className = 'family-empty';
    empty.textContent = '아직 특별한 지인 없음';
    container.appendChild(empty);
    return;
  }
  acquaintances.forEach((acq) => {
    const chip = document.createElement('span');
    chip.className = 'family-chip';
    chip.textContent = acq.label + ' · ' + acq.name;
    chip.dataset.tooltip = '지인 — ' + acq.label + ' ' + acq.name + sinceAgeSuffix(acq.sinceStageId);
    container.appendChild(chip);
  });
}
function renderAcquaintances(acquaintances) {
  renderAcquaintancesInto(acquaintancesEl, acquaintances);
}

const talentsEl = document.getElementById('talents');
const hobbiesEl = document.getElementById('hobbies');

// 재능·취미 목록("나의 재능"·"나의 취미", 2026-08-21 사용자 설계 - 17장) - 지인
// 상세와 거의 같은 패턴이지만 실제 이름이 없어 label만 보여준다(가족 상세와
//  동일). 제거 필드가 없어(applyChoice 참고) 한 번 생기면 그 판이 끝날 때까지
//  계속 유지된다.
function renderTalentsInto(container, talents) {
  container.innerHTML = '';
  if (!talents || !talents.length) {
    const empty = document.createElement('span');
    empty.className = 'family-empty';
    empty.textContent = '아직 발견한 재능 없음';
    container.appendChild(empty);
    return;
  }
  talents.forEach((t) => {
    const chip = document.createElement('span');
    chip.className = 'family-chip';
    chip.textContent = t.label;
    chip.dataset.tooltip = '재능 — ' + t.label + sinceAgeSuffix(t.sinceStageId);
    container.appendChild(chip);
  });
}
function renderTalents(talents) {
  renderTalentsInto(talentsEl, talents);
}
function renderHobbiesInto(container, hobbies) {
  container.innerHTML = '';
  if (!hobbies || !hobbies.length) {
    const empty = document.createElement('span');
    empty.className = 'family-empty';
    empty.textContent = '아직 생긴 취미 없음';
    container.appendChild(empty);
    return;
  }
  hobbies.forEach((h) => {
    const chip = document.createElement('span');
    chip.className = 'family-chip';
    chip.textContent = h.label;
    chip.dataset.tooltip = '취미 — ' + h.label + sinceAgeSuffix(h.sinceStageId);
    container.appendChild(chip);
  });
}
function renderHobbies(hobbies) {
  renderHobbiesInto(hobbiesEl, hobbies);
}

const currentOccupationEl = document.getElementById('currentOccupation');

//  현재 직업("현재 직업 상세") - 건강/가족과 달리 동시에 하나뿐이라 목록이 아니라
// 값 하나만 보여준다. 서버가 choiceLog에서 다시 계산해 내려주는 currentOccupation
// (없으면 null)을 그대로 표시만 한다.
function renderCurrentOccupation(occupation) {
  if (occupation && occupation.label) {
    currentOccupationEl.textContent = occupation.label;
    currentOccupationEl.classList.remove('is-empty');
    currentOccupationEl.dataset.tooltip = '직업 — ' + occupation.label +
      (occupation.ageRange ? ' (' + occupation.ageRange + '부터)' : '');
  } else {
    currentOccupationEl.textContent = '아직 특별한 직업 없음';
    currentOccupationEl.classList.add('is-empty');
    currentOccupationEl.dataset.tooltip = '직업 — 아직 특별한 직업을 갖지 않았어요.';
  }
}

//  직업 이력("지금까지의 직업 이력") - 엔딩 화면에서만 보여준다. 선택 요약
//  (#choiceHistoryList)과 같은 "나이 + 텍스트" 행 스타일(.choice-history-item)을
//  그대로 재사용한다.
function renderOccupationHistoryInto(container, history) {
  container.innerHTML = '';
  if (!history || !history.length) {
    container.innerHTML = '<p class="empty-msg">직업 이력이 없어요.</p>';
    return;
  }
  history.forEach((h) => {
    const row = document.createElement('div');
    row.className = 'choice-history-item';
    row.innerHTML =
      '<span class="chi-age">' + escapeHtml(h.ageRange || '') + '</span>' +
      '<span class="chi-text">' + escapeHtml(h.label || '') + '</span>';
    container.appendChild(row);
  });
}

const currentLocationEl = document.getElementById('currentLocation');

// 현재 장소("현재 장소") - 직업과 완전히 같은 패턴이지만, 값이 항상 있다는 점만
//  다르다(초기값은 서버가 내려주는 DEFAULT_LOCATION='국내' - 2026-08-18, 사용자
// 지시 "초기는 무조건 국내로 시작"). 아직 이 값을 바꾸는 선택지는 없지만
// (추후 해외 여행·이민·노동 콘텐츠 추가 예정), 표시 로직만 미리 마련해둔다.
function renderCurrentLocation(location) {
  currentLocationEl.textContent = location && location.label ? location.label : '🇰🇷 국내';
  currentLocationEl.classList.remove('is-empty');
  currentLocationEl.dataset.tooltip = '현재 장소 — ' + (location && location.label ? location.label : '🇰🇷 국내') +
    (location && location.ageRange ? ' (' + location.ageRange + '부터)' : '');
}

//  장소 이력("지금까지 머문 장소") - 엔딩 화면에서만 보여준다. 직업 이력과
// 완전히 같은 렌더 방식.
function renderLocationHistoryInto(container, history) {
  container.innerHTML = '';
  if (!history || !history.length) {
    container.innerHTML = '<p class="empty-msg">평생 국내에서만 지냈어요.</p>';
    return;
  }
  history.forEach((h) => {
    const row = document.createElement('div');
    row.className = 'choice-history-item';
    row.innerHTML =
      '<span class="chi-age">' + escapeHtml(h.ageRange || '') + '</span>' +
      '<span class="chi-text">' + escapeHtml(h.label || '') + '</span>';
    container.appendChild(row);
  });
}

let choiceFadeoutTimer = null;

// 알츠하이머(causesChoiceFadeout)가 있으면 방금 채워 넣은 선택지들이 뜨자마자
// 10초에 걸쳐 서서히 투명해진다(10초 후 opacity 0). 조건이 없으면 예전에
//  남아있을 수 있는 스타일을 지워서 항상 정상적으로 다시 보이게 한다.
// transition과 opacity를 같은 틱에서 같이 바꾸면 트랜지션이 늦게 시작되는
//  문제가 있어(다른 페이드에서 이미 겪음), 여기서도 먼저 리플로우로 "보임"
// 상태를 확정한 뒤에야 실제 페이드아웃을 건다.
function applyAlzheimersFadeout() {
  clearTimeout(choiceFadeoutTimer);
  const hasFadeout = currentHealthConditions.some((c) => c.causesChoiceFadeout);
  if (!hasFadeout) {
    choiceList.style.transition = '';
    choiceList.style.opacity = '';
    return;
  }
  choiceList.style.transition = 'none';
  choiceList.style.opacity = '1';
  void choiceList.offsetWidth;
  choiceList.style.transition = 'opacity ' + CHOICE_FADEOUT_MS + 'ms linear';
  choiceList.style.opacity = '0';
}

function renderStage(stage) {
  currentStageForAutoPlay = stage;
  autoPlayEmit('stage');
  stageName.textContent = stage.name;
  stageAge.textContent = stage.ageRange;
  storyText.textContent = stage.intro || '';
  choiceList.innerHTML = '';
  resultBox.classList.add('hidden');
  eventSceneImage.classList.add('hidden');
  nextBtn.classList.add('hidden');

  if (stage.random) {
    // 태어날 집안처럼 스스로 고를 수 없는 구간 - 가능성만 미리보기로 보여주고,
    // 실제 결정은 "주사위 굴리기" 버튼 하나로만 진행한다(서버가 무작위로 뽑음).
    stage.choices.forEach((choice) => {
      const div = document.createElement('div');
      div.className = 'choice-preview';
      div.dataset.choiceId = choice.id;
      div.textContent = '🎲 ' + choice.text;
      choiceList.appendChild(div);
    });
    const rollBtn = document.createElement('button');
    rollBtn.className = 'dice-btn primary';
    rollBtn.textContent = '🎲 주사위 굴리기';
    // rollDice(extra)로 바뀌었으니(2026-09-01, 자동진행 선호 직업용
    //  wantAdminHints 전달) click 이벤트 객체가 그대로 extra로 흘러들어가지
    // 않게 인자 없이 명시적으로 호출한다.
    rollBtn.addEventListener('click', () => rollDice());
    choiceList.appendChild(rollBtn);
    const hint = document.createElement('p');
    hint.className = 'dice-hint';
    hint.textContent = '이건 스스로 고를 수 없어요 - 0세~3세까지만 위 셋 중 하나가 무작위로 정해집니다.';
    choiceList.appendChild(hint);
    applyAlzheimersFadeout();
    return;
  }

  stage.choices.forEach((choice) => {
    const btn = document.createElement('button');
    btn.className = 'choice-btn';
    btn.dataset.choiceId = choice.id;
    btn.textContent = choice.text;
    //  requiresStockPurchase(2026-08-28, 56장 D항) - 곧바로 제출하지 않고
    // 종목 검색 모달을 먼저 띄운다. 모달에서 종목을 고른 뒤에야 실제
    //  submitChoice가 나간다(openBuyStockModal 참고).
    // 현금 부족 시 애초에 선택 불가(2026-08-31, 사용자 지시 - "부족하면 선택이
    // 안되게 해줘") - 어느 종목을 고르든 비용은 나이에만 좌우돼 모달을 열기
    //  전에도 계산 가능하다. 서버(submitChoice)도 최종 검증은 그대로 하니
    //  이건 헛클릭 방지용 - 위변조된 요청이 와도 서버가 다시 막는다.
    if (choice.requiresStockPurchase) {
      const age = parseInt(stage.ageRange, 10);
      const cost = stockInvestmentCostWon(age);
      if (lastKnownCashHoldings < cost) {
        btn.disabled = true;
        btn.classList.add('unaffordable');
        btn.dataset.tooltip = '투자 원금 ' + Math.round(cost / 10000).toLocaleString('ko-KR') + '만원이 필요해요 (현재 ' + Math.round(lastKnownCashHoldings / 10000).toLocaleString('ko-KR') + '만원 보유)';
      } else {
        btn.addEventListener('click', () => openBuyStockModal(choice.id));
      }
    } else if (choice.opensCraftModal) {
      // opensCraftModal(63장 C항 3단계) - 곧바로 submitChoice로 나이를 넘기지
      // 않고, 제작 모달부터 연다(openCraftDiyModal 참고). 이 선택지는 나이
      //  진행 없이 여러 번 다시 골라도 무방하므로 pickChoice와 달리
      //  disableChoiceList를 부르지 않는다.
      btn.addEventListener('click', () => openCraftDiyModal(choice.id));
    } else {
      btn.addEventListener('click', () => pickChoice(choice.id));
    }
    choiceList.appendChild(btn);
  });
  applyAlzheimersFadeout();
}

startBtn.addEventListener('click', async () => {
  const streamerName = nameInput.value.trim();
  if (!streamerName) return;
  startBtn.disabled = true;
  try {
    const multiplayerEnabled = !!multiplayerToggleStart.checked;
    const res = await startPlaythroughFn({ streamerName, streamerId: selectedStreamerId, multiplayerEnabled });
    await fadeOut([searchSection, reviewSection, nameSection, mainHeader]);
    renderStatBars(statBars, res.data.stats);
    renderAssets(res.data.assets, res.data.stage && res.data.stage.ageRange);
    renderCashHoldings(cashHoldingsEl, res.data.cashHoldings);
    renderHealthConditions(res.data.healthConditions);
    renderFamilyMembers(res.data.familyMembers);
    renderAcquaintances(res.data.acquaintances);
    renderCurrentOccupation(res.data.currentOccupation);
    renderCurrentLocation(res.data.currentLocation);
    renderTalents(res.data.talents);
    renderHobbies(res.data.hobbies);
    renderStage(res.data.stage);
    initAchievementBaseline(res.data);
    lastKnownRouteId = res.data.currentRoute ? res.data.currentRoute.id : null;
    initRouteTheme(res.data.currentRoute);
    enterHostMode();
    fadeIn([gameSection, worldStatePanel]);
  } catch (e) {
    console.error('인생 시작 실패:', e);
    alert('시작하지 못했어요: ' + (e.message || e));
  } finally {
    startBtn.disabled = false;
  }
});

//  결과 박스 색상 차별화 - deltas의 순합으로 이번 선택이 전체적으로 득이었는지
// 실이었는지 판정해 결과 박스 톤을 다르게 준다(2026-08-17, 사용자 지시 -
// "방송으로써 아쉬운 부분" 점검에서 나온 "결과가 좋은지 나쁜지 색으로도
// 구분이 안 됨" 항목). 완벽한 판단은 아니고(스탯 5종을 그냥 더한 값이라
// 스탯별 가중치는 없음) 어디까지나 시각적 힌트용 근사치.
function resultTone(deltas) {
  if (!deltas) return 'neutral';
  const sum = Object.values(deltas).reduce((acc, v) => acc + v, 0);
  if (sum > 0) return 'positive';
  if (sum < 0) return 'negative';
  return 'neutral';
}

// submitChoice/rollDice 응답을 공통으로 처리 - 결과 텍스트 반영, 완료 시 엔딩
//  화면으로, 아니면 "다음" 버튼을 보여준다.
//  방송 콘텐츠 백로그 5번째 항목: 사별·이혼처럼 감정적 무게가 큰 선택지는
// 다른 밝은 이벤트와 같은 속도로 넘어가면 어긋나 보여서, 화면 채도를
//  낮추고 천천히 되돌아오는 톤다운 효과를 준다(2026-08-17). 이 6개는
//  game-data.js에서 removeFamilyMembers로 사망·이혼을 표현하는 선택지
//  전부(father/mother-passes-away·choosing-divorce·losing-a-parent·
// parent-passing-50s·spouse-passes-away) - id가 고정값이라 서버 응답에
// 별도 필드 없이 selectedChoiceId만으로 판단 가능.
const EMOTIONAL_TONEDOWN_IDS = ['father-passes-away', 'mother-passes-away', 'choosing-divorce', 'losing-a-parent', 'parent-passing-50s', 'spouse-passes-away'];
const TONEDOWN_HOLD_MS = 3200;
let tonedownTimer = null;
function applyTonedownIfNeeded(selectedChoiceId) {
  if (!EMOTIONAL_TONEDOWN_IDS.includes(selectedChoiceId)) return;
  gameSection.classList.add('tonedown');
  clearTimeout(tonedownTimer);
  tonedownTimer = setTimeout(() => gameSection.classList.remove('tonedown'), TONEDOWN_HOLD_MS);
}

// ------------------------------------------------------------
// 방송 콘텐츠 백로그 6번째 항목: 재산 획득·승진/전직·새 가족·건강 회복
//  이벤트를 작은 배지 팝업 + 짧은 사운드로 알린다(2026-08-17). 서버는
// "지금 상태"만 내려주고 "이번에 뭐가 바뀌었는지"는 안 알려주므로,
//  직전 상태를 클라이언트가 따로 기억해뒀다가 diff로 판단한다.
//  ------------------------------------------------------------
const achievementPopupsEl = document.getElementById('achievementPopups');
let prevAssetIds = [];
let prevFamilyIds = [];
let prevAcquaintanceIds = [];
let prevOccupationId = null;
let prevLocationId = null;
let prevConditions = [];
let prevTalentIds = [];
let prevHobbyIds = [];

function playAchievementPop() {
  const ctx = getAudioCtx();
  if (!ctx) return;
  playTone(ctx, 880, ctx.currentTime, 0.28, 0.1);
}
function showAchievementBadge(icon, text) {
  const badge = document.createElement('span');
  badge.className = 'achievement-badge';
  badge.innerHTML = '<span class="achievement-icon">' + icon + '</span><span>' + text + '</span>';
  achievementPopupsEl.appendChild(badge);
  setTimeout(() => badge.remove(), 2300);
}

// 재시작·이어하기 시점의 "이미 갖고 있던" 상태를 기준점으로 잡아둔다 -
// 안 그러면 이어하기 직후 첫 선택에서 원래 있던 자산·가족까지 "새로
//  얻었다"고 오판할 수 있다.
function initAchievementBaseline(data) {
  prevAssetIds = (data.assets || []).map((a) => a.id);
  prevFamilyIds = (data.familyMembers || []).map((f) => f.id);
  prevAcquaintanceIds = (data.acquaintances || []).map((a) => a.id);
  prevOccupationId = data.currentOccupation ? data.currentOccupation.id : null;
  prevLocationId = data.currentLocation ? data.currentLocation.id : 'domestic';
  prevConditions = data.healthConditions || [];
  prevTalentIds = (data.talents || []).map((t) => t.id);
  prevHobbyIds = (data.hobbies || []).map((h) => h.id);
}

function celebrateAchievements(data) {
  const newAssetIds = (data.assets || []).map((a) => a.id);
  const addedAsset = (data.assets || []).find((a) => !prevAssetIds.includes(a.id));
  if (addedAsset) { showAchievementBadge('💰', addedAsset.label + ' 획득'); playAchievementPop(); }

  const newFamilyIds = (data.familyMembers || []).map((f) => f.id);
  const addedFamily = (data.familyMembers || []).find((f) => !prevFamilyIds.includes(f.id));
  if (addedFamily) { showAchievementBadge('👨‍👩‍👧', addedFamily.label + ' 생김'); playAchievementPop(); }

  const newAcquaintanceIds = (data.acquaintances || []).map((a) => a.id);
  const addedAcquaintance = (data.acquaintances || []).find((a) => !prevAcquaintanceIds.includes(a.id));
  if (addedAcquaintance) { showAchievementBadge('🤝', addedAcquaintance.label + ' ' + addedAcquaintance.name); playAchievementPop(); }

  const newOccId = data.currentOccupation ? data.currentOccupation.id : null;
  if (newOccId && newOccId !== prevOccupationId) { showAchievementBadge('💼', data.currentOccupation.label); playAchievementPop(); }

  const newLocId = data.currentLocation ? data.currentLocation.id : 'domestic';
  if (newLocId !== prevLocationId) { showAchievementBadge('✈️', data.currentLocation.label); playAchievementPop(); }

  const newConditions = data.healthConditions || [];
  const newConditionIds = newConditions.map((c) => c.id);
  const healed = prevConditions.find((c) => !newConditionIds.includes(c.id));
  if (healed) { showAchievementBadge('💊', healed.label + ' 회복'); playAchievementPop(); }

  const newTalentIds = (data.talents || []).map((t) => t.id);
  const addedTalent = (data.talents || []).find((t) => !prevTalentIds.includes(t.id));
  if (addedTalent) { showAchievementBadge('✨', addedTalent.label + ' 발견'); playAchievementPop(); }

  const newHobbyIds = (data.hobbies || []).map((h) => h.id);
  const addedHobby = (data.hobbies || []).find((h) => !prevHobbyIds.includes(h.id));
  if (addedHobby) { showAchievementBadge('🎨', addedHobby.label + ' 생김'); playAchievementPop(); }

  prevAssetIds = newAssetIds;
  prevFamilyIds = newFamilyIds;
  prevAcquaintanceIds = newAcquaintanceIds;
  prevOccupationId = newOccId;
  prevLocationId = newLocId;
  prevConditions = newConditions;
  prevTalentIds = newTalentIds;
  prevHobbyIds = newHobbyIds;
}

function applyOutcome(data, resultPrefix, selectedChoiceId) {
  updateRouteSceneImage(data.currentRoute);
  updateRouteTheme(data.currentRoute);
  updateEventSceneImage(selectedChoiceId);
  let resultText = (resultPrefix ? resultPrefix + '\n' : '') + data.result;
  // blocksHealthRecovery 조건(희귀 난치병뿐 아니라 사고 후유증 등 더 있을 수
  // 있음)을 갖고 있어서 이번 선택의 건강 회복 효과가 막혔을 때만 덧붙인다 -
  // 안 그러면 "골랐는데 건강 바가 그대로"인 게 버그처럼 보일 수 있어서.
  // 실제로 막은 조건이 무엇인지 healthConditions에서 찾아 그 라벨을 그대로
  // 써야 한다 - "난치병"으로 고정해두면 사고 후유증만 있는 플레이어에게도
  // "난치병 때문에"라고 잘못 표시되는 문제가 있었다.
  if (data.healthRecoverySuppressed) {
    const blockers = (data.healthConditions || []).filter((c) => c.blocksHealthRecovery);
    const blockerLabel = blockers.length ? blockers.map((c) => c.label).join(' · ') : '🎗️';
    resultText += '\n' + blockerLabel + ' 때문에 건강이 회복되지는 않았다.';
  }
  //  보험 가입 중 회복 가능한 질병·부상을 완전히 회피했을 때(2026-08-22, 18장 -
  // functions/index.js의 insuranceAvoidsCondition) - wealth 손실이 취소되고
  //  addCondition이 아예 안 걸렸다는 걸 결과 문구에 덧붙여, "다쳤다는데 왜 재산
  //  상세에 아무 조건도 안 생기지"라는 혼란을 막는다.
  if (data.insuranceAvoidsCondition) {
    resultText += '\n🛡️ 보험 덕분에 진단은 피하고 병원비도 들지 않았다.';
  }
  // 보험료 3년 연체로 계약이 자동 해지됐을 때(2026-08-22, 18장 -
  // functions/index.js의 insuranceLapsed) - assets에서 조용히 사라지면
  //  "왜 재산 상세에서 보험이 없어졌지"라는 혼란을 줄 수 있어 결과 문구로 알려준다.
  if (data.insuranceLapsed) {
    resultText += '\n⚠️ 보험료를 3년 연속 내지 못해 계약이 해지되었다.';
  }
  resultBox.textContent = resultText;
  resultBox.classList.remove('hidden');
  resultBox.classList.remove('tone-positive', 'tone-negative');
  const tone = resultTone(data.deltas);
  if (tone === 'positive') resultBox.classList.add('tone-positive');
  else if (tone === 'negative') resultBox.classList.add('tone-negative');
  renderStatBars(statBars, data.stats);
  flashStatChanges(statBars, data.deltas);
  celebrateIfJackpot(data.prizeLabel);
  applyTonedownIfNeeded(selectedChoiceId);
  celebrateAchievements(data);
  renderAssets(data.assets, data.nextStage && data.nextStage.ageRange);
  renderCashHoldings(cashHoldingsEl, data.cashHoldings);
  renderHealthConditions(data.healthConditions);
  renderFamilyMembers(data.familyMembers);
  renderAcquaintances(data.acquaintances);
  renderCurrentOccupation(data.currentOccupation);
  renderCurrentLocation(data.currentLocation);
  renderTalents(data.talents);
  renderHobbies(data.hobbies);
  if (selectedChoiceId) markSelectedChoice(selectedChoiceId);
  // 선택 결과는 서버(applyChoice)가 이미 lifeGame/playthroughs/{uid}에 저장을
  // 마친 뒤 응답한 것이므로, 여기서 뜨는 토스트는 실제 저장 완료를 알리는
  //  정확한 신호다(낙관적 표시가 아님).
  showToast('💾 자동저장 되었습니다');
  if (data.completed) {
    pendingNextStage = null;
    showEnding(data.ending, data.stats, data.choiceHistory, data.familyMembers, data.occupationHistory, data.assets, data.cashHoldings, data.acquaintances, data.healthConditions, data.locationHistory, data.talents, data.hobbies, data.galleryEntryId);
  } else {
    pendingNextStage = data.nextStage;
    nextBtn.classList.remove('hidden');
    autoPlayEmit('outcome');
  }
}

function disableChoiceList() {
  Array.from(choiceList.children).forEach((el) => {
    if (el.tagName === 'BUTTON') el.disabled = true;
  });
}

//  선택이 확정되면 고른 것만 원래 불투명도로 남기고, 나머지 선택지는
//  30%로 흐리게 해서 어떤 선택지가 결과를 만들었는지 한눈에 보이게 한다.
function markSelectedChoice(selectedId) {
  Array.from(choiceList.children).forEach((el) => {
    if (!el.dataset || !el.dataset.choiceId) return;
    el.style.opacity = el.dataset.choiceId === selectedId ? '1' : '0.3';
  });
}

async function pickChoice(choiceId, extra) {
  if (isWorldStatePanelOpen()) closeWorldStatePanel();
  disableChoiceList();
  try {
    const res = await submitChoiceFn(Object.assign({ choiceId }, extra));
    if (res.data && res.data.opensPropertySaleModal) {
      openPropertySaleModal(res.data.properties || []);
      return true;
    }
    if (res.data && res.data.opensInterestInvestmentSaleModal) {
      openInterestInvestmentSaleModal(res.data.investments || []);
      return true;
    }
    applyOutcome(res.data, undefined, choiceId);
    return true;
  } catch (e) {
    console.error('선택 제출 실패:', e);
    // requiresSufficientCash(2026-08-23, 사용자 지시 - "돈이 많이 필요한 재산은
    // 충분한 현금이 있을때 선택 가능하게, 현금이 부족하면 토스트메시지가 뜨게")
    //  서버가 details.reason:'insufficient-cash'로 표시해준 경우만 토스트로,
    //  나머지 오류는 기존처럼 alert로 구분한다. stock-frozen/already-held
    //  (2026-08-28, 56장 D항)도 같은 패턴으로 추가.
    if (e.details && e.details.reason === 'insufficient-cash') {
      showToast('💰 보유 현금이 부족해서 고를 수 없어요');
    } else if (e.details && e.details.reason === 'stock-frozen') {
      showToast('🧊 거래 정지(동결) 중인 종목이에요');
    } else if (e.details && e.details.reason === 'already-held') {
      showToast('📈 이미 보유 중인 종목이에요');
    } else {
      alert('선택을 처리하지 못했어요: ' + (e.message || e));
    }
    Array.from(choiceList.children).forEach((b) => { if (b.tagName === 'BUTTON') b.disabled = false; });
    return false;
  }
}

async function rollDice(extra) {
  if (isWorldStatePanelOpen()) closeWorldStatePanel();
  disableChoiceList();
  diceOverlay.classList.remove('hidden');
  try {
    // 서버 응답이 3초보다 빨리 와도 화면이 어두워지고 주사위가 도는 연출을
    //  최소 3초는 보여준 뒤에 결과를 공개한다 - 반대로 응답이 늦어지면 그만큼
    // 더 기다렸다가 공개(즉, 3초는 최소 보장 시간이지 고정 시간이 아님).
    const [res] = await Promise.all([
      rollDiceFn(extra),
      new Promise((resolve) => setTimeout(resolve, DICE_REVEAL_MS))
    ]);
    diceOverlay.classList.add('hidden');
    applyOutcome(res.data, '🎲 ' + res.data.choiceText, res.data.choiceId);
  } catch (e) {
    diceOverlay.classList.add('hidden');
    console.error('주사위 굴리기 실패:', e);
    alert('주사위를 굴리지 못했어요: ' + (e.message || e));
    Array.from(choiceList.children).forEach((b) => { if (b.tagName === 'BUTTON') b.disabled = false; });
  }
}

// 구간 이동(0세→1세 등)은 화면 전체가 아니라 stageContent(구간명/스토리/
//  선택지/결과 텍스트)만 페이드아웃→내용 교체→페이드인 한다 - 이미 갱신된
// 스탯 바/건강 상세는 이 시점엔 변화가 없으니 같이 깜빡일 필요가 없다.
function fadeToStage(stage) {
  // fadeOut()과 같은 이유로, transition 재설정과 opacity 값 변경 사이에
  // 리플로우를 강제로 끼워 넣어야 페이드아웃이 매번 확실히 끝까지 재생된다.
  stageContent.style.transition = 'none';
  stageContent.style.opacity = '1';
  void stageContent.offsetWidth;
  stageContent.style.transition = 'opacity ' + FADE_MS + 'ms ease';
  stageContent.style.opacity = '0';
  //  콘텐츠 교체(swap) 타이밍은 CSS 트랜지션 재생 시간(FADE_MS)에 살짝 여유를
  // 더 둬서(SWAP_BUFFER_MS), 스케줄링 지연으로 트랜지션이 아직 다 안 끝난
  //  상태에서 다음 구간 내용이 바뀌어 보이는 일이 없게 한다.
  setTimeout(() => {
    renderStage(stage);
    void stageContent.offsetWidth;
    stageContent.style.opacity = '1';
  }, FADE_MS + SWAP_BUFFER_MS);
}

// 멀티플레이 공개 미러 강제 동기화(2026-09-04, 실사고 대응 - "호스트에게 나타난
// 선택지가 참여자에게도 무조건 나타나야 한다" → "실시간성보다 반드시 같은
// 선택지를 선택 가능하도록 보장하는 게 가장 중요하다"). advanceMultiplayerSession은
// 인자 없이 "지금 저장된 최신 상태"를 그대로 다시 읽어 쓰는 순수 갱신이라(같은
//  결과를 여러 번 써도 안전) 성공할 때까지 짧은 간격으로 계속 재시도한다.
//
// 중요: submitChoice는 선택 제출 즉시(호스트가 아직 결과 문구를 읽는 중이고
//  "다음"을 안 눌렀어도) playthroughs의 stageIndex를 이미 다음 나이로 옮겨둔다
// (functions/index.js) - 호스트 화면은 "다음"을 눌러야만 그 다음 나이를
//  보여주는 별도의 로컬 페이드 애니메이션일 뿐, 서버 데이터는 그보다 먼저
// 앞서가 있다. 그래서 "미러 재동기화를 언제 시도할지"와 "지금 재동기화가
// 정당한지"를 분리해야 한다 - mpMirrorSyncPending이 true일 때만(=실제로
//  nextBtn을 눌러서 정당하게 다음 나이를 공개해도 되는 시점에만) 실제로
//  advanceMultiplayerSession을 부른다. 세션이 켜져 있다는 사실 자체는 동기화를
// 시작할 이유가 되지 않는다 - 그랬다가 호스트가 "다음"을 누르기도 전에 주기
// 타이머가 먼저 다음 나이를 참가자에게 공개해버리는 사고가 실제로 있었다
//  (2026-08-24에 이미 한 번 고쳐졌던 문제가 이 안전망 때문에 재발함).
let mpMirrorSyncing = false;
let mpMirrorSyncPending = false;
function attemptMultiplayerMirrorSync() {
  if (mpMirrorSyncing || !mpMirrorSyncPending || !mpHostLatestSession) return;
  mpMirrorSyncing = true;
  advanceMultiplayerSessionFn().then(() => {
    mpMirrorSyncing = false;
    mpMirrorSyncPending = false;
  }).catch((e) => {
    console.error('멀티플레이 미러 갱신 실패 - 1.5초 뒤 재시도:', e);
    mpMirrorSyncing = false;
    setTimeout(attemptMultiplayerMirrorSync, 1500);
  });
}
//  nextBtn(또는 그에 준하는, "지금 다음 나이를 공개해도 된다"고 확정된 시점)에서만
//  호출해야 한다 - 이게 "정당한 갱신 사유"를 만드는 유일한 진입점.
function requestMultiplayerMirrorSync() {
  mpMirrorSyncPending = true;
  attemptMultiplayerMirrorSync();
}

nextBtn.addEventListener('click', () => {
  if (pendingNextStage) fadeToStage(pendingNextStage);
  // 모바일에서는 결과 문구를 읽느라 화면 아래쪽까지 스크롤해 내려간 채로
  // "다음"을 누르는 경우가 많다 - 다음 구간 제목/상황 문구가 화면 위쪽에서
  // 시작되도록 맨 위로 스크롤을 되돌린다.
  window.scrollTo({ top: 0, behavior: REDUCE_MOTION ? 'auto' : 'smooth' });
  // 멀티플레이(2026-08-24, 사용자 지시 - "호스트가 다음 버튼을 눌르면
  // 참가자도 다음 이벤트를 같이 보는거야?" → "고쳐줘") - 공개 미러는
  //  선택 제출 시점이 아니라 호스트가 실제로 "다음"을 눌러 넘어가는 이
  //  순간에만 갱신된다(functions/index.js의 advanceMultiplayerSession).
  requestMultiplayerMirrorSync();
});

// ------------------------------------------------------------
//  4) 엔딩 + 갤러리 공유
//  ------------------------------------------------------------
const endingSection = document.getElementById('endingSection');
const adSlotEnding = document.getElementById('adSlotEnding');
const endingTitle = document.getElementById('endingTitle');
const endingSceneImage = document.getElementById('endingSceneImage');
//  엔딩 삽화(11장, 2026-08-24 착수) - 아직 16종 중 일부만 그려져 있다.
// assets/scenes/에 없는 엔딩은 그냥 <img>를 숨긴다(깨진 이미지 아이콘 방지).
// 새 삽화를 추가할 땐 이 맵에 한 줄만 더하면 된다.
const ENDING_SCENE_IMAGES = {
  'all-in-success': 'assets/scenes/all-in-success.jpg',
  'all-in-failure': 'assets/scenes/all-in-failure.jpg',
  'burnout': 'assets/scenes/burnout.jpg',
  'stable': 'assets/scenes/stable.jpg',
  'relationship-first': 'assets/scenes/relationship-first.jpg',
  'recluse': 'assets/scenes/recluse.jpg',
  'full-family-legacy': 'assets/scenes/full-family-legacy.jpg',
  'living-with-illness': 'assets/scenes/living-with-illness.jpg',
  'rising-after-the-fall': 'assets/scenes/rising-after-the-fall.jpg',
  'solitary-path': 'assets/scenes/solitary-path.jpg',
  'enduring-companion': 'assets/scenes/enduring-companion.jpg',
  'collapse': 'assets/scenes/collapse.jpg',
  'bankruptcy': 'assets/scenes/bankruptcy.jpg',
  'obscurity': 'assets/scenes/obscurity.jpg',
  'despair': 'assets/scenes/despair.jpg',
  'isolation': 'assets/scenes/isolation.jpg'
};

// 루트 진입 삽화(11장 2순위, 2026-08-24 착수) - 새 루트에 막 들어선 그
// 턴에만(이전 턴엔 없던 루트가 이번 턴부터 생김) 결과 박스 위에 한 번
//  보여준다. lastKnownRouteId는 시작/이어하기 응답으로 한 번 초기화해두고
// (이미 진행 중이던 루트를 "방금 진입"으로 오인해 다시 보여주지 않기 위해)
//  applyOutcome이 매번 갱신한다.
const routeSceneImage = document.getElementById('routeSceneImage');
const ROUTE_SCENE_IMAGES = {
  'entertainment-industry': 'assets/scenes/entertainment-industry.jpg',
  'actor': 'assets/scenes/actor.jpg',
  'artist': 'assets/scenes/artist.jpg',
  'sports-elite': 'assets/scenes/sports-elite.jpg',
  'soccer-manager': 'assets/scenes/soccer-manager.jpg',
  'study-abroad-usa': 'assets/scenes/study-abroad-usa.jpg',
  'us-settled-life': 'assets/scenes/us-settled-life.jpg',
  'pro-gamer': 'assets/scenes/pro-gamer.jpg',
  'esports-coach': 'assets/scenes/esports-coach.jpg',
  'teen-entrepreneur': 'assets/scenes/teen-entrepreneur.jpg',
  'student-leadership': 'assets/scenes/student-leadership.jpg',
  'prison': 'assets/scenes/prison.jpg',
  'developer': 'assets/scenes/developer.jpg',
  'youth-politics': 'assets/scenes/youth-politics.jpg',
  'small-business': 'assets/scenes/small-business.jpg',
  'regular-employee': 'assets/scenes/regular-employee.jpg',
  'logistics': 'assets/scenes/logistics.jpg'
};
let lastKnownRouteId = null;
function updateRouteSceneImage(currentRoute) {
  const newRouteId = currentRoute ? currentRoute.id : null;
  if (newRouteId && newRouteId !== lastKnownRouteId && ROUTE_SCENE_IMAGES[newRouteId]) {
    routeSceneImage.src = ROUTE_SCENE_IMAGES[newRouteId];
    routeSceneImage.alt = currentRoute.label || '';
    routeSceneImage.classList.remove('hidden');
  } else {
    routeSceneImage.removeAttribute('src');
    routeSceneImage.classList.add('hidden');
  }
  lastKnownRouteId = newRouteId;
}
//  루트 테마 UI(2026-08-25, 사용자 지시) - 루트에 맞춰 #gameSection 전체
// 배경·버튼 스타일이 dissolve로 전환된다. 시범 구현으로 developer(개발자)
// 루트 하나만 - 나머지 루트는 검증 후 이 맵에 한 줄씩 추가하면 된다.
//  lastKnownRouteId(삽화용)와 달리 이건 "루트가 활성인 동안 계속" 적용돼야
// 하는 상태라 별도 변수로 추적한다.
//
// 클래스가 둘로 나뉜다(2026-08-25, 사용자 지적 - "배경도 페이드
// 전환되는거야?" 확인 후 분리) - 바깥 배경(body)은 패널이 안 가려주는
// 항상 보이는 영역이라 지연 없이 즉시 바꿔야 background-color transition이
// 실제로 눈에 보이고, 패널 안쪽(#gameSection)은 아직 다 안 사라진 상태에서
// 색이 바뀌면 순간적으로 튀어 보이므로(pop) 완전히 투명해지는 350ms
//  시점까지 미룬다.
const ROUTE_THEME_IDS = { developer: true, logistics: true, prison: true, 'pro-gamer': true, 'esports-coach': true, 'sports-elite': true, 'soccer-manager': true, 'study-abroad-usa': true, 'us-settled-life': true, 'entertainment-industry': true, actor: true, artist: true, 'youth-politics': true, 'teen-entrepreneur': true, 'student-leadership': true, 'small-business': true, 'regular-employee': true, 'civil-servant-route': true, police: true, lawyer: true, trader: true, 'teacher-route': true };
function routeBgClass(id) { return 'route-bg-' + id; }
function routePanelClass(id) { return 'route-theme-' + id; }
let currentThemeRouteId = null;
const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const logisticsRobot = document.getElementById('logisticsRobot');
function applyOuterBgClass(routeId) {
  Object.keys(ROUTE_THEME_IDS).forEach((id) => document.body.classList.remove(routeBgClass(id)));
  if (routeId && ROUTE_THEME_IDS[routeId]) document.body.classList.add(routeBgClass(routeId));
  // 물류 이송 로봇 - logistics 테마일 때만, 바깥 배경과 같은 타이밍(즉시)에 등장/퇴장.
  logisticsRobot.classList.toggle('hidden', routeId !== 'logistics');
}
function applyPanelThemeClass(routeId) {
  Object.keys(ROUTE_THEME_IDS).forEach((id) => gameSection.classList.remove(routePanelClass(id)));
  if (routeId && ROUTE_THEME_IDS[routeId]) gameSection.classList.add(routePanelClass(routeId));
}
//  새로고침·재개 직후처럼 화면이 막 나타나는 시점엔 dissolve 없이 즉시 적용.
function initRouteTheme(currentRoute) {
  currentThemeRouteId = currentRoute ? currentRoute.id : null;
  applyOuterBgClass(currentThemeRouteId);
  applyPanelThemeClass(currentThemeRouteId);
}
function updateRouteTheme(currentRoute) {
  const newRouteId = currentRoute ? currentRoute.id : null;
  if (newRouteId === currentThemeRouteId) return;
  const oldThemed = !!(currentThemeRouteId && ROUTE_THEME_IDS[currentThemeRouteId]);
  const newThemed = !!(newRouteId && ROUTE_THEME_IDS[newRouteId]);
  currentThemeRouteId = newRouteId;
  if (!oldThemed && !newThemed) return;
  if (prefersReducedMotion) {
    applyOuterBgClass(newRouteId);
    applyPanelThemeClass(newRouteId);
    return;
  }
  applyOuterBgClass(newRouteId); // 바깥 배경은 즉시 - CSS transition이 알아서 부드럽게 흘려준다
  gameSection.classList.add('route-theme-fade');
  setTimeout(() => {
    applyPanelThemeClass(newRouteId); // 패널 안쪽은 완전히 투명해진 뒤 스냅
    gameSection.classList.remove('route-theme-fade');
  }, 350);
}
//  감정적 전환점 삽화(11장 3순위, 2026-08-24 착수) - 특정 choice.id를 선택한
// 바로 그 결과에만 한 번 표시하고, 다음 스테이지로 넘어가면(renderStage) 숨긴다.
// 루트 진입과 달리 재진입 방지용 상태 추적이 필요 없다 - 이 choice들은 전부
//  removeFamilyMembers 등으로 한 번 일어나면 되돌릴 수 없는 단발성 이벤트라
// 같은 선택을 다시 고를 수 없기 때문.
const eventSceneImage = document.getElementById('eventSceneImage');
const EVENT_SCENE_IMAGES = {
  'father-passes-away': 'assets/scenes/father-passes-away.jpg',
  'mother-passes-away': 'assets/scenes/mother-passes-away.jpg',
  'losing-a-parent': 'assets/scenes/losing-a-parent.jpg',
  'parent-passing-50s': 'assets/scenes/parent-passing-50s.jpg',
  'spouse-passes-away': 'assets/scenes/spouse-passes-away.jpg',
  'wedding-day': 'assets/scenes/wedding.jpg',
  'late-remarriage': 'assets/scenes/wedding.jpg',
  'choosing-divorce': 'assets/scenes/choosing-divorce.jpg',
  'first-childbirth': 'assets/scenes/first-childbirth.jpg',
  'first-home-purchase': 'assets/scenes/first-home.jpg',
  'usl-first-home-purchase-30': 'assets/scenes/first-home.jpg'
};
function updateEventSceneImage(selectedChoiceId) {
  if (selectedChoiceId && EVENT_SCENE_IMAGES[selectedChoiceId]) {
    eventSceneImage.src = EVENT_SCENE_IMAGES[selectedChoiceId];
    eventSceneImage.alt = '';
    eventSceneImage.classList.remove('hidden');
  } else {
    eventSceneImage.removeAttribute('src');
    eventSceneImage.classList.add('hidden');
  }
}
const endingText = document.getElementById('endingText');
const endingStatBars = document.getElementById('endingStatBars');
const endingFamilyMembersEl = document.getElementById('endingFamilyMembers');
const endingFamilyPanelTitle = document.getElementById('endingFamilyPanelTitle');
const endingAcquaintancesEl = document.getElementById('endingAcquaintances');
const occupationHistoryListEl = document.getElementById('occupationHistoryList');
const locationHistoryListEl = document.getElementById('locationHistoryList');
const endingTalentsEl = document.getElementById('endingTalents');
const endingHobbiesEl = document.getElementById('endingHobbies');
const choiceHistorySection = document.getElementById('choiceHistorySection');
const choiceHistoryList = document.getElementById('choiceHistoryList');
const reviewWriteSection = document.getElementById('reviewWriteSection');
const gallerySection = document.getElementById('gallerySection');
const restartSection = document.getElementById('restartSection');
const shareBtn = document.getElementById('shareBtn');
const restartBtn = document.getElementById('restartBtn');

// 지금까지 선택한 선택지 목록 - 서버(choiceLog를 STAGES와 대조해 풀어낸 값)가
//  그대로 내려주는 stageName/ageRange/choiceText를 순서대로 나열만 한다. 내 엔딩
//  화면과 갤러리의 "다른 유저 선택 기록"이 같은 형식을 쓰므로 컨테이너만 받는다.
function renderChoiceHistoryInto(container, history) {
  container.innerHTML = '';
  if (!history || !history.length) {
    container.innerHTML = '<p class="empty-msg">기록된 선택이 없어요.</p>';
    return;
  }
  history.forEach((h) => {
    const row = document.createElement('div');
    row.className = 'choice-history-item';
    row.innerHTML =
      '<span class="chi-age">' + escapeHtml(h.ageRange || '') + '</span>' +
      '<span class="chi-text">' + escapeHtml(h.choiceText || '') + '</span>';
    container.appendChild(row);
  });
}

//  엔딩 문구 표시 → 지금까지 선택한 선택지들 표시 → 다른 유저 인생 → 재시작
// 안내 순서로 보여준다(각 section의 DOM 순서가 곧 화면에 보이는 순서). 게임
// 화면에서 엔딩 화면으로 넘어가는 것도 다른 전환들과 같은 페이드로 통일한다.
async function showEnding(ending, stats, choiceHistory, familyMembers, occupationHistory, assets, cashHoldings, acquaintances, healthConditions, locationHistory, talents, hobbies, galleryEntryId) {
  currentStageForAutoPlay = null;
  autoPlayEmit('ending');
  if (INSTANT_ENDING_IDS.includes(ending.id)) {
    triggerCrisisEffect();
    await new Promise((resolve) => setTimeout(resolve, REDUCE_MOTION ? 200 : 650));
  }
  closeWorldStatePanel();
  await fadeOut([mainHeader, gameSection, worldStatePanel]);

  endingTitle.textContent = ending.title;
  const sceneImageSrc = ENDING_SCENE_IMAGES[ending.id];
  if (sceneImageSrc) {
    endingSceneImage.src = sceneImageSrc;
    endingSceneImage.alt = ending.title;
    endingSceneImage.classList.remove('hidden');
  } else {
    endingSceneImage.removeAttribute('src');
    endingSceneImage.classList.add('hidden');
  }
  endingText.textContent = ending.text;
  renderStatBars(endingStatBars, stats);
  renderAssetsInto(endingAssetsEl, assets);
  renderCashHoldings(endingCashHoldingsEl, cashHoldings);
  renderHealthConditionsInto(endingHealthConditionsEl, healthConditions);
  //  collapse/bankruptcy 등 즉시 종료 엔딩은 100세가 아니라 그 전 나이에
  //  끝나므로, "곁에 남은 가족" 패널 제목도 실제로 삶이 끝난 나이를 보여줘야
  //  한다 - choiceHistory의 마지막 항목이 곧 마지막으로 선택을 고른 구간
  // (=삶이 끝난 시점)이라 거기서 ageRange를 가져온다.
  const endedAtAgeRange = (choiceHistory && choiceHistory.length) ? choiceHistory[choiceHistory.length - 1].ageRange : '100세';
  endingFamilyPanelTitle.textContent = endedAtAgeRange + ', 곁에 남은 가족';
  renderFamilyMembersInto(endingFamilyMembersEl, familyMembers);
  renderAcquaintancesInto(endingAcquaintancesEl, acquaintances);
  renderOccupationHistoryInto(occupationHistoryListEl, occupationHistory);
  renderLocationHistoryInto(locationHistoryListEl, locationHistory);
  renderTalentsInto(endingTalentsEl, talents);
  renderHobbiesInto(endingHobbiesEl, hobbies);
  renderChoiceHistoryInto(choiceHistoryList, choiceHistory);
  //  자동 갤러리 등록(2026-09-08) - 서버가 조건에 맞아 이미 등록했으면
  // galleryEntryId가 채워져 온다. 그럴 땐 수동 공유 버튼을 눌러도
  // already-exists 에러만 뜨니, 애초에 "이미 공유됨" 상태로 보여준다.
  if (galleryEntryId) {
    shareBtn.disabled = true;
    shareBtn.textContent = '갤러리에 자동으로 등록됐어요!';
  } else {
    shareBtn.disabled = false;
    shareBtn.textContent = '갤러리에 공유하기';
  }

  //  게임 후기 작성 폼이 엔딩화면 안에 있다(2026-09-09) - 엔딩을 달성했다는
  // 조건 자체가 이 화면에 있다는 사실로 이미 보장되므로 별도 확인 없이 연다.
  setupReviewForm();

  fadeIn([endingSection, choiceHistorySection, reviewWriteSection, gallerySection, restartSection]);
  // fadeIn이 hidden 클래스를 떼고 강제 리플로우까지 끝낸 뒤라, 이 시점엔
  // scoreChartEl.clientWidth가 이미 실제 레이아웃 폭을 갖고 있다(숨겨진 채로
  //  그리면 폭 0으로 그려져 버림).
  renderScoreChart(scoreChartEl, scoreChartSummaryEl, choiceHistory);
}

shareBtn.addEventListener('click', async () => {
  shareBtn.disabled = true;
  try {
    await shareToGalleryFn();
    shareBtn.textContent = '공유됐어요!';
  } catch (e) {
    console.error('공유 실패:', e);
    alert('공유하지 못했어요: ' + (e.message || e));
    shareBtn.disabled = false;
  }
});

restartBtn.addEventListener('click', () => window.location.reload());

// ------------------------------------------------------------
//  5) 공개 갤러리 - "다른 유저는 어떤 인생을 살았을까?"
// ------------------------------------------------------------
const galleryList = document.getElementById('galleryList');

// 갤러리 항목을 클릭(펼치기)하면 그때 그 항목의 선택 기록만 따로 불러온다 -
// lifeGame/galleryChoiceLogs/{entryId}는 gallery 목록 실시간 구독과는 별개
// 노드라, 펼치기 전까진 안 읽는다. 같은 항목을 다시 펼 때 또 읽지 않도록
//  항목별로 한 번 불러온 결과는 캐시해둔다.
const choiceLogCache = new Map();
// chartCanvas/chartSummaryEl은 선택사항 - #choiceHistorySection과 같은
//  buildChoiceHistory() 결과를 쓰는 곳이면 어디든 재사용하려고 만든 렌더러라
// (엔딩 화면의 renderScoreChart 참고) 이미 stats가 함께 내려온다. 2026-08-18
//  사용자 지시("다른 인생을 펼쳐봤을때도 선그래프 확인 가능하게")로 갤러리
// 항목을 펼칠 때도 같은 함수로 그린다 - details가 열려야(펼쳐져야) canvas가
// 실제 레이아웃 폭을 가지므로, toggle 이벤트로 열린 뒤에만 호출한다.
async function loadGalleryChoiceLog(entryId, container, chartCanvas, chartSummaryEl) {
  if (choiceLogCache.has(entryId)) {
    const history = choiceLogCache.get(entryId);
    renderChoiceHistoryInto(container, history);
    renderScoreChart(chartCanvas, chartSummaryEl, history);
    return;
  }
  container.innerHTML = '<p class="empty-msg">불러오는 중...</p>';
  try {
    const file = await fetchLifeGalleryFile(entryId);
    const history = file ? (file.choiceLog || []) : ((await get(ref(db, 'lifeGame/galleryChoiceLogs/' + entryId))).val() || []);
    if (file) galleryDetailsCache.set(entryId, file.details || {});
    choiceLogCache.set(entryId, history);
    renderChoiceHistoryInto(container, history);
    renderScoreChart(chartCanvas, chartSummaryEl, history);
  } catch (err) {
    console.error('선택 기록 조회 실패:', err);
    container.innerHTML = '<p class="empty-msg">선택 기록을 불러오지 못했어요.</p>';
  }
}

//  갤러리 상세 패널(건강·가족·지인·재산·직업·장소, 2026-08-18 사용자 지시) -
//  loadGalleryChoiceLog와 완전히 같은 lazy-load + 캐시 패턴. 옛날에 공유된
// 항목(galleryDetails가 생기기 전)은 스냅샷이 없을 수 있어 빈 배열/기본값으로
// 대체해 기존 renderXxxInto 함수들이 "특별한 OO 없음" 플레이스홀더를 그대로
//  보여주게 한다 - 에러로 처리하지 않는다.
const galleryDetailsCache = new Map();
function renderGalleryDetails(details, els) {
  renderAssetsInto(els.assetsListEl, details.assets || []);
  renderHealthConditionsInto(els.healthListEl, details.healthConditions || []);
  renderFamilyMembersInto(els.familyListEl, details.familyMembers || []);
  renderAcquaintancesInto(els.acquaintanceListEl, details.acquaintances || []);
  renderOccupationHistoryInto(els.occupationListEl, details.occupationHistory || []);
  renderLocationHistoryInto(els.locationListEl, details.locationHistory || []);
  renderTalentsInto(els.talentListEl, details.talents || []);
  renderHobbiesInto(els.hobbyListEl, details.hobbies || []);
}
async function loadGalleryDetails(entryId, els) {
  if (galleryDetailsCache.has(entryId)) {
    renderGalleryDetails(galleryDetailsCache.get(entryId), els);
    return;
  }
  try {
    const file = await fetchLifeGalleryFile(entryId);
    if (file) choiceLogCache.set(entryId, file.choiceLog || []);
    const details = file ? (file.details || {}) : ((await get(ref(db, 'lifeGame/galleryDetails/' + entryId))).val() || {});
    galleryDetailsCache.set(entryId, details);
    renderGalleryDetails(details, els);
  } catch (err) {
    console.error('상세 정보 조회 실패:', err);
    renderGalleryDetails({}, els);
  }
}

function renderGalleryList(val) {
  const entries = Object.keys(val)
    .map((id) => Object.assign({ id }, val[id]))
    .sort((a, b) => (b.sharedAt || 0) - (a.sharedAt || 0))
    .slice(0, 30);
  if (!entries.length) {
    galleryList.innerHTML = '<p class="empty-msg">아직 공유된 인생이 없어요. 첫 번째가 되어보세요!</p>';
    return;
  }
  galleryList.innerHTML = '';
  entries.forEach((e) => {
    const details = document.createElement('details');
    details.className = 'gallery-entry';

    const summary = document.createElement('summary');
    summary.className = 'gallery-item';
    summary.innerHTML =
      '<span class="g-left"><span class="g-caret">▸</span><span class="g-name">' + escapeHtml(e.streamerName || '이름 없음') + '</span></span>' +
      '<span class="g-ending">' + escapeHtml((e.ending && e.ending.title) || '') + '</span>';
    details.appendChild(summary);

    //  관리자 전용 삭제 버튼(2026-08-24, 사용자 지시) - <summary> 안에 넣으면
    //  클릭이 details 토글과 겹치므로 바깥에 별도로 붙이고 stopPropagation으로
    // 분리한다.
    if (isAdminUser) {
      const adminDeleteBtn = document.createElement('button');
      adminDeleteBtn.type = 'button';
      adminDeleteBtn.className = 'gallery-admin-delete-btn';
      adminDeleteBtn.textContent = '🗑 관리자 삭제';
      adminDeleteBtn.addEventListener('click', async (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        if (!confirm('"' + (e.streamerName || '이름 없음') + '"의 갤러리 항목을 삭제할까요? 되돌릴 수 없습니다.')) return;
        adminDeleteBtn.disabled = true;
        try {
          await adminDeleteGalleryEntryFn({ entryId: e.id });
        } catch (err) {
          console.error('갤러리 항목 삭제 실패:', err);
          alert('삭제에 실패했어요: ' + (err.message || err));
          adminDeleteBtn.disabled = false;
        }
      });
      details.appendChild(adminDeleteBtn);
    }

    // 다섯 스탯 최종값(2026-08-18, 사용자 지시 - "갤러리에 공유된 다른 유저
    // 인생을 볼때도 스탯과 상세 기능이 기록되게 해줘") - stats는 이미
    // lifeGame/gallery 목록 구독에 포함돼 있던 값이라(리더보드용으로 먼저
    // 저장돼 있었음) 따로 불러올 필요 없이 바로 그린다. 아래 건강·가족·지인·
    //  재산·직업·장소 상세와 달리 펼치기 전에도 이미 갖고 있는 데이터라 lazy
    //  load 대상이 아니다.
    const statBarsWrap = document.createElement('div');
    statBarsWrap.className = 'stat-bars gallery-detail-panel';
    details.appendChild(statBarsWrap);
    renderStatBars(statBarsWrap, e.stats || {});

    const chartWrap = document.createElement('div');
    chartWrap.className = 'asset-panel gallery-score-chart-wrap';
    const chartTitle = document.createElement('p');
    chartTitle.className = 'asset-panel-title';
    chartTitle.textContent = '인생 종합 점수 추이';
    const chartSummary = document.createElement('p');
    chartSummary.className = 'score-chart-summary';
    const chartCanvas = document.createElement('canvas');
    chartCanvas.className = 'score-chart';
    chartWrap.appendChild(chartTitle);
    chartWrap.appendChild(chartSummary);
    chartWrap.appendChild(chartCanvas);
    details.appendChild(chartWrap);

    // 상세 패널들(건강·가족·지인·재산·직업·장소) - galleryChoiceLogs와 같은
    //  이유로 펼칠 때만 lifeGame/galleryDetails/{entryId}에서 따로 읽는다
    //  (loadGalleryDetails 참고). 엔딩 화면과 똑같은 클래스를 재사용해 별도
    //  CSS가 필요 없다.
    const assetWrap = document.createElement('div');
    assetWrap.className = 'asset-panel gallery-detail-panel';
    const assetTitle = document.createElement('p');
    assetTitle.className = 'asset-panel-title';
    assetTitle.textContent = '남긴 재산';
    const cashEl = document.createElement('p');
    cashEl.className = 'cash-holdings';
    renderCashHoldings(cashEl, e.cashHoldings || 0);
    const assetsListEl = document.createElement('div');
    assetsListEl.className = 'assets-list';
    assetWrap.appendChild(assetTitle);
    assetWrap.appendChild(cashEl);
    assetWrap.appendChild(assetsListEl);
    details.appendChild(assetWrap);

    const healthWrap = document.createElement('div');
    healthWrap.className = 'health-panel gallery-detail-panel';
    const healthTitle = document.createElement('p');
    healthTitle.className = 'health-panel-title';
    healthTitle.textContent = '마지막 건강 상태';
    const healthListEl = document.createElement('div');
    healthListEl.className = 'health-conditions';
    healthWrap.appendChild(healthTitle);
    healthWrap.appendChild(healthListEl);
    details.appendChild(healthWrap);

    const familyWrap = document.createElement('div');
    familyWrap.className = 'family-panel gallery-detail-panel';
    const familyTitle = document.createElement('p');
    familyTitle.className = 'family-panel-title';
    familyTitle.textContent = (e.endedAtAge || 100) + '세, 곁에 남은 가족';
    const familyListEl = document.createElement('div');
    familyListEl.className = 'family-members';
    familyWrap.appendChild(familyTitle);
    familyWrap.appendChild(familyListEl);
    details.appendChild(familyWrap);

    const acquaintanceWrap = document.createElement('div');
    acquaintanceWrap.className = 'family-panel gallery-detail-panel';
    const acquaintanceTitle = document.createElement('p');
    acquaintanceTitle.className = 'family-panel-title';
    acquaintanceTitle.textContent = '인생에서 만난 지인';
    const acquaintanceListEl = document.createElement('div');
    acquaintanceListEl.className = 'family-members';
    acquaintanceWrap.appendChild(acquaintanceTitle);
    acquaintanceWrap.appendChild(acquaintanceListEl);
    details.appendChild(acquaintanceWrap);

    const occupationWrap = document.createElement('div');
    occupationWrap.className = 'occupation-panel gallery-detail-panel';
    const occupationTitle = document.createElement('p');
    occupationTitle.className = 'occupation-panel-title';
    occupationTitle.textContent = '지금까지의 직업 이력';
    const occupationListEl = document.createElement('div');
    occupationListEl.className = 'choice-history-list';
    occupationWrap.appendChild(occupationTitle);
    occupationWrap.appendChild(occupationListEl);
    details.appendChild(occupationWrap);

    const locationWrap = document.createElement('div');
    locationWrap.className = 'occupation-panel gallery-detail-panel';
    const locationTitle = document.createElement('p');
    locationTitle.className = 'occupation-panel-title';
    locationTitle.textContent = '지금까지 머문 장소';
    const locationListEl = document.createElement('div');
    locationListEl.className = 'choice-history-list';
    locationWrap.appendChild(locationTitle);
    locationWrap.appendChild(locationListEl);
    details.appendChild(locationWrap);

    const talentWrap = document.createElement('div');
    talentWrap.className = 'family-panel gallery-detail-panel';
    const talentTitle = document.createElement('p');
    talentTitle.className = 'family-panel-title';
    talentTitle.textContent = '재능';
    const talentListEl = document.createElement('div');
    talentListEl.className = 'family-members';
    talentWrap.appendChild(talentTitle);
    talentWrap.appendChild(talentListEl);
    details.appendChild(talentWrap);

    const hobbyWrap = document.createElement('div');
    hobbyWrap.className = 'family-panel gallery-detail-panel';
    const hobbyTitle = document.createElement('p');
    hobbyTitle.className = 'family-panel-title';
    hobbyTitle.textContent = '취미';
    const hobbyListEl = document.createElement('div');
    hobbyListEl.className = 'family-members';
    hobbyWrap.appendChild(hobbyTitle);
    hobbyWrap.appendChild(hobbyListEl);
    details.appendChild(hobbyWrap);

    const logEl = document.createElement('div');
    logEl.className = 'choice-history-list gallery-choice-log';
    details.appendChild(logEl);

    details.addEventListener('toggle', () => {
      if (details.open) {
        loadGalleryChoiceLog(e.id, logEl, chartCanvas, chartSummary);
        loadGalleryDetails(e.id, { assetsListEl, healthListEl, familyListEl, acquaintanceListEl, occupationListEl, locationListEl, talentListEl, hobbyListEl });
      }
    });

    galleryList.appendChild(details);
  });
}

function applyGalleryVal(val) {
  latestGallerySnapVal = val;
  loadLeaderboard();
  renderGalleryList(val);
  if (isAdminUser) renderAdminGalleryList(val);
}
// 일반 방문자는 공개 파일(최근 30건)만 읽는다. 관리자·파일 없음일 때만 실시간 구독.
let galleryRealtimeOn = false;
function subscribeGalleryRealtime() {
  if (galleryRealtimeOn) return;
  galleryRealtimeOn = true;
  onValue(ref(db, 'lifeGame/galleryPublic'), (snap) => {
    lifeMetaLeaderboard = null;
    applyGalleryVal(snap.val() || {});
  }, (err) => {
    console.error('갤러리 읽기 실패:', err);
    galleryList.innerHTML = '<p class="empty-msg">갤러리를 불러올 수 없습니다.</p>';
  });
}
fetchLifeMeta().then((meta) => {
  if (galleryRealtimeOn) return;
  if (meta && meta.gallery) {
    lifeMetaLeaderboard = meta.leaderboard || null;
    applyGalleryVal(meta.gallery);
  } else {
    subscribeGalleryRealtime();
  }
});

// ------------------------------------------------------------
// 방송 콘텐츠 백로그 7번째 항목: 리더보드("역대 최고 기록", 2026-08-17).
// 위 갤러리 구독은 최근 30건만 유지하므로(entries.slice(0, 30)) 그걸로는
// "역대" 기록을 정확히 매길 수 없다 - 별도로 lifeGame/gallery 전체를 한 번
//  get()으로 읽어와 직접 계산한다(이미 전체가 공개 읽기 노드라 새 보안 규칙
// 불필요). 두 카테고리만 우선 구현: 💰 역대 최고 부자 엔딩(cashHoldings
//  최댓값), 💀 최연소 사망(즉시 사망 엔딩 5종 중 endedAtAge 최솟값 - 100세
//  완주는 "사망"이 아니라 집계에서 제외).
// ------------------------------------------------------------
const leaderboardEl = document.getElementById('leaderboard');
function renderLeaderboardRow(icon, label, name, valueText) {
  const row = document.createElement('div');
  row.className = 'leaderboard-row';
  row.innerHTML =
    '<span class="lb-icon">' + icon + '</span>' +
    '<span class="lb-label">' + label + '</span>' +
    '<span class="lb-name">' + escapeHtml(name) + '</span>' +
    '<span class="lb-value">' + escapeHtml(valueText) + '</span>';
  return row;
}
// 갤러리 구독이 이미 받은 값으로 계산한다(같은 노드를 한 번 더 읽지 않음, 2026-12-21).
function loadLeaderboard() {
  try {
    if (lifeMetaLeaderboard) {
      const b = lifeMetaLeaderboard;
      leaderboardEl.innerHTML = '';
      if (b.richest && b.richest.cashHoldings > 0) {
        leaderboardEl.appendChild(renderLeaderboardRow('💰', '최고 부자', b.richest.streamerName || '이름 없음', formatCashHoldings(b.richest.cashHoldings)));
      }
      if (b.youngestDeath) {
        leaderboardEl.appendChild(renderLeaderboardRow('💀', '최연소 사망', b.youngestDeath.streamerName || '이름 없음', b.youngestDeath.endedAtAge + '세 · ' + ((b.youngestDeath.ending && b.youngestDeath.ending.title) || '')));
      }
      return;
    }
    const val = latestGallerySnapVal || {};
    const entries = Object.values(val);
    if (!entries.length) return;

    leaderboardEl.innerHTML = '';

    const richest = entries.reduce((best, e) => ((e.cashHoldings || 0) > ((best && best.cashHoldings) || -1) ? e : best), null);
    if (richest && richest.cashHoldings > 0) {
      leaderboardEl.appendChild(renderLeaderboardRow('💰', '최고 부자', richest.streamerName || '이름 없음', formatCashHoldings(richest.cashHoldings)));
    }

    const deaths = entries.filter((e) => e.ending && INSTANT_ENDING_IDS.includes(e.ending.id) && typeof e.endedAtAge === 'number');
    const youngestDeath = deaths.reduce((best, e) => (e.endedAtAge < ((best && best.endedAtAge) ?? 101) ? e : best), null);
    if (youngestDeath) {
      leaderboardEl.appendChild(renderLeaderboardRow('💀', '최연소 사망', youngestDeath.streamerName || '이름 없음', youngestDeath.endedAtAge + '세 · ' + (youngestDeath.ending.title || '')));
    }
  } catch (err) {
    console.error('리더보드 읽기 실패:', err);
  }
}

// ------------------------------------------------------------
//  devbar 자동 스크롤 (넘칠 때만) - 다른 페이지들과 동일 로직
// ------------------------------------------------------------
(function setupDevbarMarquee() {
  const viewport = document.getElementById('devbarViewport');
  const track = document.getElementById('devbarTrack');
  if (!viewport || !track) return;
  function rebuild() {
    track.querySelectorAll('[data-clone]').forEach((el) => el.remove());
    track.classList.remove('auto-scroll');
    track.style.removeProperty('--devbar-duration');
    if (track.scrollWidth <= viewport.clientWidth) return;
    const originalWidth = track.scrollWidth;
    Array.prototype.slice.call(track.children).forEach((child) => {
      const clone = child.cloneNode(true);
      clone.setAttribute('data-clone', 'true');
      clone.setAttribute('aria-hidden', 'true');
      clone.setAttribute('tabindex', '-1');
      track.appendChild(clone);
    });
    const duration = Math.max(8, originalWidth / 40);
    track.style.setProperty('--devbar-duration', duration + 's');
    track.classList.add('auto-scroll');
  }
  rebuild();
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(rebuild, 200);
  });
})();
// ============================================================
// 멀티플레이 시청자 참여(13장, 2026-08-24 구현) - 설계는 기획서 13장 참고.
// 호스트 단독 결정권(투표는 표시용) - 실제 스탯을 바꾸는 유일한 경로는
// submitChoiceFn/rollDiceFn뿐이고, 여기서는 그 위에 얹는 표시·투표 레이어만
// 다룬다.
//  ============================================================
const multiplayerToggleStart = document.getElementById('multiplayerToggleStart');
const multiplayerToggleGame = document.getElementById('multiplayerToggleGame');
const mpHostPanel = document.getElementById('mpHostPanel');
const mpParticipantListEl = document.getElementById('mpParticipantList');
const mpParticipantBanner = document.getElementById('mpParticipantBanner');
const mpParticipantHostLabel = document.getElementById('mpParticipantHostLabel');
const mpLeaveBtn = document.getElementById('mpLeaveBtn');
const multiplayerSessionListEl = document.getElementById('multiplayerSessionList');
const joinMultiplayerModal = document.getElementById('joinMultiplayerModal');
const joinMultiplayerHostName = document.getElementById('joinMultiplayerHostName');
const joinMultiplayerNicknameInput = document.getElementById('joinMultiplayerNicknameInput');
const joinMultiplayerSubmitBtn = document.getElementById('joinMultiplayerSubmitBtn');
const closeJoinMultiplayerBtn = document.getElementById('closeJoinMultiplayerBtn');
const joinAdModal = document.getElementById('joinAdModal');
const closeJoinAdBtn = document.getElementById('closeJoinAdBtn');

const setMultiplayerEnabledFn = httpsCallable(functions, 'setMultiplayerEnabled');
const joinMultiplayerSessionFn = httpsCallable(functions, 'joinMultiplayerSession');
const kickParticipantFn = httpsCallable(functions, 'kickParticipant');
const advanceMultiplayerSessionFn = httpsCallable(functions, 'advanceMultiplayerSession');
const leaveMultiplayerSessionFn = httpsCallable(functions, 'leaveMultiplayerSession');
const submitMultiplayerVoteFn = httpsCallable(functions, 'submitMultiplayerVote');

let mpHostListenersAttached = false;
let mpHostLatestSession = null;
let mpHostLatestVotes = {};
let mpFrozenVoteCounts = null;
let mpParticipantMode = false;
let mpParticipantHostUid = null;
let mpParticipantUnsub = null;
let mpParticipantVotesUnsub = null;
let mpParticipantLatestVotes = {};
let mpParticipantCurrentStage = null;
let mpPendingJoinHostUid = null;
let mpPendingJoinHostName = '';

// 후원 스트리머 배너(2026-09-09) - 검색화면 상단·엔딩화면·멀티플레이 참가·
//  모바일 하단배너 네 자리 모두 lifeGame/currentSponsor 하나를 그대로 반영한다
//  (기존 애드픽 제휴 배너 A/B/C 로테이션을 대체). 후원 중이 아니면(만료
// 포함) 각 자리에 "스트리머 홍보하기" CTA만 보여준다 - 로그인 여부와
// 무관하게 항상 구독한다(currentSponsor는 공개 읽기 노드).
const SPONSOR_SLOTS = ['search', 'ending', 'join', 'anchor'];
let latestSponsor = null;
function renderSponsorBanners() {
  const active = !!(latestSponsor && latestSponsor.endAt > Date.now());
  SPONSOR_SLOTS.forEach((slot) => {
    const activeEl = document.getElementById('sponsorActive_' + slot);
    const ctaEl = document.getElementById('sponsorCta_' + slot);
    const labelEl = document.getElementById('sponsorLabel_' + slot);
    if (!activeEl || !ctaEl) return;
    if (active) {
      const link = document.getElementById('sponsorAvatarLink_' + slot);
      const img = document.getElementById('sponsorAvatar_' + slot);
      const name = document.getElementById('sponsorName_' + slot);
      if (link) link.href = latestSponsor.stationLink || '#';
      if (img) img.src = latestSponsor.previewImg || '';
      if (name) name.textContent = latestSponsor.nickname || '';
      activeEl.classList.remove('hidden');
      ctaEl.classList.add('hidden');
      if (labelEl) labelEl.classList.add('hidden');
    } else {
      activeEl.classList.add('hidden');
      ctaEl.classList.remove('hidden');
      if (labelEl) labelEl.classList.remove('hidden');
    }
  });
}
onValue(ref(db, 'lifeGame/currentSponsor'), (snap) => {
  latestSponsor = snap.val();
  renderSponsorBanners();
});
SPONSOR_SLOTS.forEach((slot) => {
  const ctaEl = document.getElementById('sponsorCta_' + slot);
  if (ctaEl) ctaEl.addEventListener('click', () => window.openSponsorModal());
});

// 스트리머 홍보는 통합상점 캐시로 결제한다(2026-12-24). 신청 즉시 차감되고 관리자가
// 승인하면 노출, 거절하면 전액 환불된다. 금액 판정은 서버(sponsor-cash.js)가 한다.
const SPONSOR_CASH_PER_DAY = 10;
const SPONSOR_MAX_DAYS = 7;
const CASH_CHARGE_URL = 'https://neezu-crypto.github.io/streamer-game-series-shop/customer-center.html';
const SPONSOR_PENDING_VERIFICATION_KEY = 'lifeGameSponsorPendingVerification';
const SPONSOR_DRAFT_KEY = 'lifeGameSponsorDraft';
const sponsorModal = document.getElementById('sponsorModal');
const sponsorNicknameInput = document.getElementById('sponsorNicknameInput');
const sponsorSoopIdInput = document.getElementById('sponsorSoopIdInput');
const sponsorProfilePreview = document.getElementById('sponsorProfilePreview');
const sponsorProfilePreviewImage = document.getElementById('sponsorProfilePreviewImage');
const sponsorProfilePreviewStatus = document.getElementById('sponsorProfilePreviewStatus');
const sponsorDaysInput = document.getElementById('sponsorDaysInput');
const sponsorCostPreview = document.getElementById('sponsorCostPreview');
const submitSponsorBtn = document.getElementById('submitSponsorBtn');
const sponsorFormStep = document.getElementById('sponsorFormStep');
const sponsorCashBalance = document.getElementById('sponsorCashBalance');
const sponsorCashNotice = document.getElementById('sponsorCashNotice');
const sponsorDonationStep = document.getElementById('sponsorDonationStep');
const sponsorDonationStepMessage = document.getElementById('sponsorDonationStepMessage');
const confirmSponsorDonationBtn = document.getElementById('confirmSponsorDonationBtn');
const restartSponsorRequestBtn = document.getElementById('restartSponsorRequestBtn');
let sponsorBalance = null; // null = 확인 중
let sponsorAccountLinked = null;
let sponsorBalanceUnsubscribe = null;
let sponsorWalletUid = '';
let sponsorSubmitting = false;
let sponsorStatusPollTimer = null;
let sponsorProfilePreviewTimer = null;
let sponsorProfilePreviewRequestId = 0;

function updateSponsorProfilePreview() {
  clearTimeout(sponsorProfilePreviewTimer);
  const soopId = sponsorSoopIdInput.value.trim().toLowerCase();
  const requestId = ++sponsorProfilePreviewRequestId;
  if (!/^[a-z0-9]{2,20}$/.test(soopId)) {
    sponsorProfilePreview.classList.add('hidden');
    sponsorProfilePreviewImage.classList.add('hidden');
    sponsorProfilePreviewImage.removeAttribute('src');
    sponsorProfilePreviewStatus.textContent = '';
    return;
  }

  sponsorProfilePreview.classList.remove('hidden');
  sponsorProfilePreviewImage.classList.add('hidden');
  sponsorProfilePreviewStatus.textContent = 'SOOP 프로필 이미지를 불러오는 중…';
  sponsorProfilePreviewTimer = setTimeout(() => {
    if (requestId !== sponsorProfilePreviewRequestId) return;
    const prefix = soopId.slice(0, 2);
    const profileImageUrl = 'https://stimg.sooplive.com/LOGO/' + prefix + '/' + soopId + '/' + soopId + '.jpg';
    sponsorProfilePreviewImage.onload = () => {
      if (requestId !== sponsorProfilePreviewRequestId) return;
      sponsorProfilePreviewImage.classList.remove('hidden');
      sponsorProfilePreviewStatus.textContent = 'SOOP 프로필 미리보기';
    };
    sponsorProfilePreviewImage.onerror = () => {
      if (requestId !== sponsorProfilePreviewRequestId) return;
      sponsorProfilePreviewImage.classList.add('hidden');
      sponsorProfilePreviewStatus.textContent = '프로필 이미지를 불러올 수 없어요. 아이디를 확인해주세요.';
    };
    if (sponsorProfilePreviewImage.src === profileImageUrl) {
      if (sponsorProfilePreviewImage.complete) {
        if (sponsorProfilePreviewImage.naturalWidth > 0) sponsorProfilePreviewImage.onload();
        else sponsorProfilePreviewImage.onerror();
      }
      return;
    }
    sponsorProfilePreviewImage.src = profileImageUrl;
  }, 250);
}

sponsorSoopIdInput.addEventListener('input', updateSponsorProfilePreview);

function readSponsorDays() {
  const days = Number(sponsorDaysInput.value);
  return Number.isInteger(days) && days >= 1 && days <= SPONSOR_MAX_DAYS ? days : 0;
}

function updateSponsorCostPreview() {
  const days = readSponsorDays();
  const cost = days * SPONSOR_CASH_PER_DAY;
  sponsorCostPreview.textContent = days ? cost.toLocaleString() + '캐시' : '기간을 확인해 주세요';
  const known = sponsorAccountLinked !== null && (sponsorAccountLinked === false || sponsorBalance !== null);
  const short = sponsorAccountLinked && sponsorBalance !== null && days > 0 && sponsorBalance < cost;
  sponsorCashBalance.textContent = sponsorAccountLinked === false ? '로그인 필요'
    : sponsorBalance === null ? '확인 중' : sponsorBalance.toLocaleString() + '캐시';
  sponsorCashNotice.textContent = sponsorAccountLinked === false ? '통합 캐시는 로그인한 계정에 충전하고 쓸 수 있어요.'
    : short ? (cost - sponsorBalance).toLocaleString() + '캐시가 부족해요. 충전이 승인되면 이 화면의 잔액이 바로 바뀌어요.' : '';
  sponsorCashNotice.classList.toggle('hidden', !sponsorCashNotice.textContent);
  submitSponsorBtn.textContent = sponsorSubmitting ? '신청하는 중…' : sponsorAccountLinked === false ? '로그인하고 신청하기'
    : days ? cost.toLocaleString() + '캐시로 신청하기' : '캐시로 신청하기';
  submitSponsorBtn.disabled = sponsorSubmitting || !known || (sponsorAccountLinked && (!days || short));
}
sponsorDaysInput.addEventListener('input', updateSponsorCostPreview);

function readSponsorSaved() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SPONSOR_PENDING_VERIFICATION_KEY) || 'null'); } catch (_) { /* 깨진 기록은 무시 */ }
  if (!saved || !/^[A-Za-z0-9_-]{1,200}$/.test(String(saved.requestId || ''))) return null;
  // 다른 계정에서 접수한 신청은 이 계정 화면에 보여 주지 않는다.
  if (saved.uid && (!currentUser || saved.uid !== currentUser.uid)) return null;
  return saved;
}
function writeSponsorSaved(saved) {
  try {
    if (saved) localStorage.setItem(SPONSOR_PENDING_VERIFICATION_KEY, JSON.stringify(saved));
    else localStorage.removeItem(SPONSOR_PENDING_VERIFICATION_KEY);
  } catch (_) { /* 저장소를 못 쓰면 이번 화면에서만 상태를 보여 준다 */ }
}

function showSponsorForm() {
  sponsorDonationStep.classList.add('hidden');
  sponsorFormStep.classList.remove('hidden');
  updateSponsorCostPreview();
  updateSponsorProfilePreview();
}

function showSponsorStatus(message, { action = '', disabled = false, restart = false } = {}) {
  sponsorDonationStepMessage.textContent = message;
  confirmSponsorDonationBtn.textContent = action;
  confirmSponsorDonationBtn.disabled = disabled;
  confirmSponsorDonationBtn.classList.toggle('hidden', !action);
  restartSponsorRequestBtn.classList.toggle('hidden', !restart);
  sponsorFormStep.classList.add('hidden');
  sponsorDonationStep.classList.remove('hidden');
}

function renderSponsorSaved(saved) {
  if (!saved) { showSponsorForm(); return; }
  if (saved.cash && !saved.submitted) {
    showSponsorStatus('지난 신청이 끝까지 접수됐는지 확인하지 못했어요. 아래 버튼을 누르면 같은 신청으로 이어서 처리해요. 이미 차감됐다면 다시 차감되지 않아요.\n' +
      saved.nickname + ' (@' + saved.soopId + ') · ' + saved.days + '일 · ' + Number(saved.cashAmount).toLocaleString() + '캐시', { action: '이어서 신청하기' });
  } else if (saved.cash) {
    showSponsorStatus('✅ ' + Number(saved.cashAmount).toLocaleString() + '캐시로 신청이 접수됐어요. 관리자가 승인한 때부터 ' + saved.days +
      '일 동안 노출되고, 승인되지 않으면 캐시를 전액 돌려드려요.');
  } else if (Number(saved.donationCompletedAt) > 0) {
    showSponsorStatus('예전 별풍선 방식으로 접수한 신청이에요. 후원 완료를 알려 주셔서 운영자가 내역을 확인하고 있어요.', { restart: true });
  } else {
    showSponsorStatus('예전 별풍선 방식으로 접수했고 아직 후원 전인 신청이에요. 이제 홍보는 통합 캐시로 신청해요. 이미 별풍선을 보내셨다면 아래 버튼으로 알려 주세요.',
      { action: '이미 별풍선을 보냈어요', restart: true });
  }
}

async function watchSponsorWallet() {
  const user = currentUser;
  if (!user || (sponsorWalletUid === user.uid && sponsorAccountLinked)) return;
  stopSponsorWallet();
  sponsorWalletUid = user.uid;
  updateSponsorCostPreview();
  let linked = user.providerData.length > 0;
  if (!linked) {
    try {
      const info = (await get(ref(sharedDb, 'users/' + user.uid))).val() || {};
      linked = info.googleLinked === true || info.kakaoLinked === true || info.streamerVerified === true;
    } catch (error) { console.warn('계정 상태 확인 실패:', error); }
  }
  if (sponsorWalletUid !== user.uid || sponsorModal.classList.contains('hidden')) return;
  sponsorAccountLinked = linked;
  if (linked) {
    sponsorBalanceUnsubscribe = onValue(ref(sharedDb, 'gameSeriesWallet/accounts/' + user.uid + '/balanceCash'), (snap) => {
      sponsorBalance = Math.max(0, Math.floor(Number(snap.val()) || 0));
      updateSponsorCostPreview();
    }, (error) => console.warn('통합 캐시 잔액 확인 실패:', error));
  }
  updateSponsorCostPreview();
}
function stopSponsorWallet() {
  if (sponsorBalanceUnsubscribe) sponsorBalanceUnsubscribe();
  sponsorBalanceUnsubscribe = null;
  sponsorBalance = null;
  sponsorAccountLinked = null;
  sponsorWalletUid = '';
}

window.openSponsorModal = function () {
  sponsorModal.classList.remove('hidden');
  renderSponsorSaved(readSponsorSaved());
  watchSponsorWallet();
  refreshPendingSponsorStatus();
  clearInterval(sponsorStatusPollTimer);
  sponsorStatusPollTimer = setInterval(refreshPendingSponsorStatus, 20000);
};
window.closeSponsorModal = function () {
  sponsorModal.classList.add('hidden');
  clearInterval(sponsorStatusPollTimer);
  sponsorStatusPollTimer = null;
  stopSponsorWallet();
};
document.getElementById('closeSponsorBtn').addEventListener('click', window.closeSponsorModal);
document.getElementById('openCashChargeBtn').addEventListener('click', () => {
  window.open(CASH_CHARGE_URL, '_blank', 'noopener');
});

// 로그인하면 계정이 바뀌며 새로고침될 수 있어, 입력한 내용을 탭에 잠시 남겨 두고 이어서 연다.
function loginForSponsor() {
  try {
    sessionStorage.setItem(SPONSOR_DRAFT_KEY, JSON.stringify({
      at: Date.now(), nickname: sponsorNicknameInput.value, soopId: sponsorSoopIdInput.value, days: sponsorDaysInput.value,
    }));
  } catch (_) { /* 저장소를 못 쓰면 다시 입력한다 */ }
  window.closeSponsorModal();
  seriesLogin.open({ then: resumeSponsorDraft });
}
function resumeSponsorDraft() {
  let draft = null;
  try { draft = JSON.parse(sessionStorage.getItem(SPONSOR_DRAFT_KEY) || 'null'); sessionStorage.removeItem(SPONSOR_DRAFT_KEY); } catch (_) { return; }
  if (!draft || Date.now() - Number(draft.at) > 10 * 60 * 1000) return;
  sponsorNicknameInput.value = String(draft.nickname || '');
  sponsorSoopIdInput.value = String(draft.soopId || '');
  sponsorDaysInput.value = String(draft.days || '1');
  window.openSponsorModal();
}

// 로그인 뒤 새로고침된 경우와 다른 페이지의 '홍보 신청' 링크(?sponsor=1)에서 신청 창을 이어서 연다.
let sponsorAutoOpenChecked = false;
function openSponsorAfterSignIn() {
  if (!sponsorModal.classList.contains('hidden')) window.openSponsorModal();
  if (sponsorAutoOpenChecked) return;
  sponsorAutoOpenChecked = true;
  resumeSponsorDraft();
  const url = new URL(window.location.href);
  if (url.searchParams.get('sponsor') !== '1') return;
  url.searchParams.delete('sponsor');
  history.replaceState(history.state, '', url);
  if (sponsorModal.classList.contains('hidden')) window.openSponsorModal();
}

async function sendSponsorRequest(saved) {
  sponsorSubmitting = true;
  updateSponsorCostPreview();
  confirmSponsorDonationBtn.disabled = true;
  try {
    await submitLifeGameSponsorRequestFn({ nickname: saved.nickname, soopId: saved.soopId, days: saved.days, requestId: saved.requestId });
    saved.submitted = true;
    writeSponsorSaved(saved);
    renderSponsorSaved(saved);
  } catch (e) {
    // 서버가 분명히 거절한 신청은 번호를 버리고, 결과를 모르는 오류는 같은 번호로 이어서 처리한다.
    const code = String((e && e.code) || '').replace('functions/', '');
    const refused = ['invalid-argument', 'failed-precondition', 'permission-denied', 'unauthenticated', 'already-exists', 'aborted', 'resource-exhausted'].includes(code);
    if (refused) writeSponsorSaved(null);
    renderSponsorSaved(refused ? null : saved);
    alert((refused && e.message) || '신청 결과를 확인하지 못했어요. 잠시 후 이어서 신청해 주세요.');
  } finally {
    sponsorSubmitting = false;
    updateSponsorCostPreview();
  }
}

submitSponsorBtn.addEventListener('click', async () => {
  if (sponsorSubmitting) return;
  if (!sponsorAccountLinked) { loginForSponsor(); return; }
  const nickname = sponsorNicknameInput.value.trim();
  const soopId = sponsorSoopIdInput.value.trim().toLowerCase();
  const days = readSponsorDays();
  if (!nickname) { alert('닉네임을 입력해주세요.'); return; }
  if (!/^[a-z0-9]{2,20}$/.test(soopId)) { alert('SOOP 아이디는 영문 소문자/숫자 2~20자로 입력해주세요.'); return; }
  if (!days) { alert('노출 기간은 1~7일 사이로 입력해주세요.'); return; }
  const cashAmount = days * SPONSOR_CASH_PER_DAY;
  if (!confirm(nickname + ' (@' + soopId + ') 홍보를 ' + days + '일 신청할까요?\n통합 캐시 ' + cashAmount + '캐시가 바로 차감돼요.')) return;
  const requestId = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
  const saved = { cash: true, uid: currentUser.uid, requestId, nickname, soopId, days, cashAmount, submitted: false };
  writeSponsorSaved(saved);
  await sendSponsorRequest(saved);
});

confirmSponsorDonationBtn.addEventListener('click', async () => {
  const saved = readSponsorSaved();
  if (!saved || sponsorSubmitting) return;
  if (saved.cash) { await sendSponsorRequest(saved); return; }
  confirmSponsorDonationBtn.disabled = true;
  try {
    const result = await markLifeGameSponsorDonationCompleteFn({ requestId: saved.requestId });
    saved.donationCompletedAt = Number(result.data && result.data.donationCompletedAt) || Date.now();
    writeSponsorSaved(saved);
    renderSponsorSaved(saved);
  } catch (e) {
    alert((e && e.message) || '후원 완료를 접수하지 못했어요. 다시 시도해주세요.');
    confirmSponsorDonationBtn.disabled = false;
  }
});

async function refreshPendingSponsorStatus() {
  const saved = readSponsorSaved();
  if (!saved || (saved.cash && !saved.submitted) || document.hidden || sponsorModal.classList.contains('hidden')) return;
  try {
    const data = (await getLifeGameSponsorRequestStatusFn({ requestId: saved.requestId })).data || {};
    if (data.status !== 'approved' && data.status !== 'rejected') return;
    const endText = Number(data.endAt) > 0 ? ' ' + new Date(Number(data.endAt)).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '까지 노출돼요.' : '';
    showSponsorStatus(data.status === 'approved'
      ? '🎉 홍보 신청이 승인됐어요.' + endText
      : '홍보 신청이 승인되지 않았어요.' + (data.cash ? ' ' + Number(data.refundCash).toLocaleString() + '캐시를 모두 돌려드렸어요.' : ''), { restart: true });
    clearInterval(sponsorStatusPollTimer);
    sponsorStatusPollTimer = null;
  } catch (error) {
    console.warn('인생게임 홍보 신청 상태 확인 실패:', error);
  }
}

restartSponsorRequestBtn.addEventListener('click', () => {
  writeSponsorSaved(null);
  sponsorNicknameInput.value = '';
  sponsorSoopIdInput.value = '';
  sponsorDaysInput.value = '1';
  showSponsorForm();
});

let mpMyLastVoteChoiceId = null;
let mpMyLastVoteStageId = null;

//  ---- 호스트 쪽: 내 uid 기준 세션·투표를 한 번만 구독해두고, 존재 여부로
// 패널 표시를 그때그때 판단한다(2026-08-19 "게임도중 토글 변경 가능" 대응 -
// 별도 활성화 신호 없이도 문서 존재 자체가 곧 상태) ----
function attachMultiplayerHostListeners() {
  if (mpHostListenersAttached || !currentUser || !lifePublicId) return;
  mpHostListenersAttached = true;
  const hostUid = currentUser.uid;
  const mySessionRef = ref(db, 'lifeGame/multiplayerSessions/' + hostUid);
  onValue(ref(db, 'lifeGame/multiplayerSessionsPublic/' + lifePublicId), (snap) => {
    mpHostLatestSession = snap.val();
    setGameSeriesEmoteRoom(mpHostLatestSession ? lifePublicId : 'public');
    renderHostMultiplayerPanel();
    //  연결이 끊기면 처음 화면에서도 참가 불가능하게(2026-08-24, 사용자 지시 -
    //  "호스트의 연결이 끊기면... 확인해줘" → "그렇게 해주고") - 세션이 있을
    //  때마다(재접속·재생성 포함) onDisconnect를 다시 걸어 이 커넥션이 끊기는
    // 순간 서버가 자동으로 이 문서를 지우게 한다. RTDB 규칙상 호스트 본인
    // uid는 자기 세션을 "삭제"만 할 수 있어(생성/수정은 여전히 Cloud
    //  Function 전용) 이 등록 자체가 데이터 무결성을 해치지 않는다. 세션이
    //  없어지면(정상 종료) 이미 걸어둔 예약은 취소한다 - 안 그러면 다음에
    //  재접속해 새로 만든 세션을 "이전 연결"의 onDisconnect가 뒤늦게 지워버릴
    // 수 있다.
    if (mpHostLatestSession) {
      onDisconnect(mySessionRef).remove().catch((e) => console.error('onDisconnect 등록 실패:', e));
    } else {
      onDisconnect(mySessionRef).cancel().catch(() => {});
    }
  });
  onValue(ref(db, 'lifeGame/multiplayerVotesPublic/' + lifePublicId), (snap) => {
    mpHostLatestVotes = snap.val() || {};
    renderHostMultiplayerPanel();
  });
}

//  정당하게 요청된(mpMirrorSyncPending=true) 미러 갱신이 어떤 이유로 재시도
// 체인이 끊긴 채 방치되지 않도록 2초마다 한 번씩 다시 깨워보는 이중 안전망
// (2026-09-04). attemptMultiplayerMirrorSync는 mpMirrorSyncPending이 이미
//  true일 때만 실제로 동작하므로 - 즉 nextBtn을 눌러 "다음 나이를 공개해도
// 된다"는 정당한 요청이 실제로 있었을 때만 - 세션이 켜져 있다는 사실만으로
// 이 타이머가 먼저 나서서 미공개 상태(선택은 했지만 "다음"은 안 누른 상태)를
// 참가자에게 먼저 흘려버리는 일은 없다.
setInterval(attemptMultiplayerMirrorSync, 2000);

function renderHostMultiplayerPanel() {
  if (mpParticipantMode) return; // 참가자 모드에서는 이 패널 자체를 안 씀
  multiplayerToggleGame.checked = !!mpHostLatestSession;
  mpParticipantListEl.innerHTML = '';
  if (!mpHostLatestSession) return;
  const participants = mpHostLatestSession.participants || {};
  //  선택지별 투표 수 - choiceList 버튼 옆에 배지로 붙인다(주사위 구간도 동일).
  // mpFrozenVoteCounts(2026-08-24, 사용자 지시 - "호스트가 선택하면 참가자들의
  //  최종투표결과가 사라지는데... 호스트의 선택 후에도 보이게 해줘") - 호스트가
  // 선택을 제출하는 순간 세션 미러의 stage는 이미 다음 나이로 넘어가 있어서
  // (mpHostLatestSession.stage.id가 곧바로 다음 턴 것이 됨), 라이브 투표 집계를
  // 그대로 쓰면 방금 끝난 턴의 투표가 즉시 0으로 보였다. disableChoiceList
  // 시점(제출 직전, 아직 이전 나이 기준)에 한 번 얼려두고, 다음 renderStage가
  //  실제로 다음 나이 화면을 그릴 때(= "다음" 버튼을 눌러 진짜로 넘어갈 때)
  // 해제해 그 사이(결과 확인 중)엔 계속 보이게 한다.
  let countByChoiceId;
  if (mpFrozenVoteCounts) {
    countByChoiceId = mpFrozenVoteCounts;
  } else {
    const currentStageId = mpHostLatestSession.stage && mpHostLatestSession.stage.id;
    const votesForStage = (currentStageId && mpHostLatestVotes[currentStageId]) || {};
    countByChoiceId = {};
    Object.values(votesForStage).forEach((choiceId) => {
      countByChoiceId[choiceId] = (countByChoiceId[choiceId] || 0) + 1;
    });
  }
  Array.from(choiceList.children).forEach((el) => {
    const cid = el.dataset && el.dataset.choiceId;
    if (!cid) return;
    const existingBadge = el.querySelector('.mp-vote-count');
    if (existingBadge) existingBadge.remove();
    const count = countByChoiceId[cid] || 0;
    if (count > 0) {
      const badge = document.createElement('span');
      badge.className = 'mp-vote-count';
      badge.textContent = count + '표';
      el.appendChild(badge);
    }
  });
  const participantUids = Object.keys(participants);
  if (!participantUids.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-msg';
    empty.style.margin = '0';
    empty.textContent = '아직 참가자가 없어요.';
    mpParticipantListEl.appendChild(empty);
    return;
  }
  participantUids.forEach((puid) => {
    const row = document.createElement('div');
    row.className = 'mp-participant-row';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = '🙋 ' + participants[puid];
    row.appendChild(nameSpan);
    const kickBtn = document.createElement('button');
    kickBtn.type = 'button';
    kickBtn.className = 'mp-kick-btn';
    kickBtn.textContent = '강퇴';
    kickBtn.addEventListener('click', async () => {
      if (!confirm('"' + participants[puid] + '"님을 강퇴할까요?')) return;
      kickBtn.disabled = true;
      try {
        await kickParticipantFn({ targetPublicId: puid });
      } catch (e) {
        console.error('강퇴 실패:', e);
        alert('강퇴에 실패했어요: ' + (e.message || e));
        kickBtn.disabled = false;
      }
    });
    row.appendChild(kickBtn);
    mpParticipantListEl.appendChild(row);
  });
}

multiplayerToggleGame.addEventListener('change', async () => {
  const enabled = multiplayerToggleGame.checked;
  // 멀티플레이는 서버 판정이 필요해 판 시작 때만 켤 수 있다(2026-12-21 전환).
  if (localGame) {
    multiplayerToggleGame.checked = false;
    showToast('👥 멀티플레이는 새 판을 시작할 때 켤 수 있어요');
    return;
  }
  multiplayerToggleGame.disabled = true;
  try {
    await setMultiplayerEnabledFn({ enabled });
  } catch (e) {
    console.error('멀티플레이 토글 실패:', e);
    alert('설정을 바꾸지 못했어요: ' + (e.message || e));
    multiplayerToggleGame.checked = !enabled;
  } finally {
    multiplayerToggleGame.disabled = false;
  }
});

async function enterHostMode() {
  mpParticipantMode = false;
  document.body.classList.remove('mp-participant-mode');
  mpParticipantBanner.classList.add('hidden');
  mpHostPanel.classList.remove('hidden');
  renderAdminAutoPlayVisibility();
  attachMultiplayerHostListeners();
  //  새로고침 후 이어하기(2026-08-24, 사용자 지시 - "호스트가 페이지를
  // 새로고침해서 게임을 이어할때 참가자 목록을 다시 갱신되게 해줘") - 위
  //  attachMultiplayerHostListeners()는 이미 구독 중이면 아무 일도 안 하므로
  // (mpHostListenersAttached 플래그), 이 화면이 다시 보이는 시점에 지금 갖고
  // 있는 최신 값으로 한 번 더 명시적으로 그려서 확실히 최신 상태로 맞춘다.
  renderHostMultiplayerPanel();
  if (!currentUser) return;
  // 브라우저 판정 판은 서버에 진행 기록이 없으므로 멀티플레이 세션을 다시 확인하지 않는다.
  if (localGame) { applyVehicleTheftInbox(); return; }

  //  연결 끊김 후 재접속 시 세션 재생성(2026-08-24, 사용자 지시 - "호스트가
  //  다시 게임을 이어하면 그때 다시 참가 가능하게 해줘") - onDisconnect로
  // 세션이 지워졌더라도, playthroughs에 저장해둔 "이 유저가 멀티플레이를
  // 켜뒀었는지" 선호도가 true이면 setMultiplayerEnabled(true)로 다시 만든다.
  //  세션이 이미 살아있는 상태에서 이걸 호출하면 참가자 목록이 빈 값으로
  //  통째로 덮어써지므로(setMultiplayerEnabled의 재생성 로직은 항상 새로
  //  set()함), 반드시 "지금 세션이 없을 때만" 호출해야 한다 - 이미 있으면
  // (정상 이어하기, 아직 연결이 안 끊긴 경우) 대신 advanceMultiplayerSession으로
  // stage/stats만 최신화한다("다음"을 누르기 전에 새로고침한 경우의 시차 보정,
  // 기존 로직 그대로).
  try {
    const [sessionSnap, prefSnap] = await Promise.all([
      get(ref(db, 'lifeGame/multiplayerSessionsPublic/' + lifePublicId)),
      get(ref(db, 'lifeGame/playthroughs/' + currentUser.uid + '/multiplayerEnabled'))
    ]);
    if (sessionSnap.exists()) {
      await advanceMultiplayerSessionFn();
    } else if (prefSnap.val()) {
      await setMultiplayerEnabledFn({ enabled: true });
    }
  } catch (e) {
    console.error('멀티플레이 세션 재확인 실패:', e);
  }
}

// renderStage가 선택지 버튼을 다시 그릴 때마다(구간 전환 등) 투표 수 배지도
// 함께 다시 붙어야 하므로, renderStage 호출 직후 이어서 패널을 다시 그린다 -
//  renderStage 본체를 직접 수정하지 않고 감싸는 쪽이 기존 페이드 애니메이션
//  로직과 덜 얽힌다.
const originalRenderStageForMp = renderStage;
renderStage = function (stage) {
  // 다음 나이 화면이 실제로 그려지는 시점 = 얼려뒀던 투표 수를 해제하고 이번
  //  새 나이의 라이브 집계로 되돌아갈 시점(위 mpFrozenVoteCounts 주석 참고).
  mpFrozenVoteCounts = null;
  originalRenderStageForMp(stage);
  if (!mpParticipantMode) renderHostMultiplayerPanel();
};

const originalDisableChoiceListForMp = disableChoiceList;
disableChoiceList = function () {
  if (!mpParticipantMode && mpHostLatestSession) {
    const currentStageId = mpHostLatestSession.stage && mpHostLatestSession.stage.id;
    const votesForStage = (currentStageId && mpHostLatestVotes[currentStageId]) || {};
    const snapshot = {};
    Object.values(votesForStage).forEach((choiceId) => {
      snapshot[choiceId] = (snapshot[choiceId] || 0) + 1;
    });
    mpFrozenVoteCounts = snapshot;
  }
  originalDisableChoiceListForMp();
};

//  ------------------------------------------------------------
//  검색 화면 - 진행중인 다른 유저의 게임 목록
// ------------------------------------------------------------
let mpLatestSessionListVal = {};
function renderMultiplayerSessionList() {
  const val = mpLatestSessionListVal;
  const myPublicId = lifePublicId;
  const entries = Object.keys(val)
    .filter((hostPublicId) => hostPublicId !== myPublicId && val[hostPublicId] && val[hostPublicId].completed !== true)
    .map((hostPublicId) => Object.assign({ hostPublicId }, val[hostPublicId]))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 30);
  if (!entries.length) {
    multiplayerSessionListEl.innerHTML = '<p class="empty-msg">지금 진행중인 다른 유저의 게임이 없어요.</p>';
    return;
  }
  multiplayerSessionListEl.innerHTML = '';
  entries.forEach((e) => {
    const item = document.createElement('div');
    item.className = 'mp-session-item';
    const left = document.createElement('span');
    left.innerHTML = '<span class="mp-session-name">' + escapeHtml(e.streamerName || '이름 없음') + '</span>' +
      '<span class="mp-session-age">' + escapeHtml((e.stage && e.stage.ageRange) || '') + '</span>';
    item.appendChild(left);
    const joinBtn = document.createElement('button');
    joinBtn.type = 'button';
    joinBtn.className = 'primary';
    joinBtn.textContent = '참가하기';
    joinBtn.addEventListener('click', () => openJoinMultiplayerModal(e.hostPublicId, e.streamerName || '이름 없음'));
    item.appendChild(joinBtn);
    multiplayerSessionListEl.appendChild(item);
  });
}
onValue(ref(db, 'lifeGame/multiplayerSessionsPublic'), (snap) => {
  mpLatestSessionListVal = snap.val() || {};
  renderMultiplayerSessionList();
}, (err) => {
  console.error('진행중인 게임 목록 읽기 실패:', err);
  multiplayerSessionListEl.innerHTML = '<p class="empty-msg">목록을 불러올 수 없습니다.</p>';
});
// currentUser가 이 구독보다 늦게 확정될 수 있어(비동기 로그인), auth가
// 확정되는 시점에도 한 번 다시 그려서 "내 게임이 잠깐 내 목록에 뜨는" 경합을
// 없앤다.
onAuthStateChanged(auth, (user) => { if (user) renderMultiplayerSessionList(); });

//  ------------------------------------------------------------
// 게임 후기(2026-09-08, 사용자 지시 - "검색란 밑 새로운 영역을 후기
//  작성영역으로 쓰고싶다"). 계정당 1개(서버가 uid를 키로 강제), 완료 이력이
//  있어야 작성 가능 - 서버가 최종 검증하지만 여기선 폼을 미리 잠가서 헛수고를
// 막는다. 인증 스트리머는 프로필이 서버에서 자동으로 첨부되므로 "내 방송국
// 홍보하기" 체크박스는 애초에 필요 없어 숨긴다. 미인증 유저가 체크하고 적은
//  닉네임/SOOP 아이디는 자기 신고식 도용을 막기 위해 저장 시점에 "인증됨"으로
// 박제하지 않고, 카드를 그릴 때마다 streamerVerifications를 다시 조회해서
// 실제 승인 여부를 살아있게 확인한다(승인 전엔 "인증 대기중"으로만 표시).
// ------------------------------------------------------------
const reviewSummaryEl = document.getElementById('reviewSummary');
const reviewListEl = document.getElementById('reviewList');
const reviewFormWrapEl = document.getElementById('reviewFormWrap');
const reviewStarsEl = document.getElementById('reviewStars');
const reviewTextInputEl = document.getElementById('reviewTextInput');
const reviewPromoteLabelEl = document.getElementById('reviewPromoteLabel');
const reviewPromoteCheckboxEl = document.getElementById('reviewPromoteCheckbox');
const reviewPromoteFieldsEl = document.getElementById('reviewPromoteFields');
const reviewPromoteNicknameEl = document.getElementById('reviewPromoteNickname');
const reviewPromoteSoopIdEl = document.getElementById('reviewPromoteSoopId');
const submitReviewBtnEl = document.getElementById('submitReviewBtn');
const reviewFormHintEl = document.getElementById('reviewFormHint');

document.addEventListener('life-streamer-verification-approved', () => {
  reviewPromoteLabelEl.classList.add('hidden');
  reviewPromoteFieldsEl.classList.add('hidden');
});

let reviewSelectedRating = 0;
let latestReviewsVal = {};

// 라이트 테마에서 --text-faint(꺼진 별)와 --gold(켜진 별)이 둘 다 비슷한 갈색
// 계열이라 색만으로는 구분이 잘 안 된다는 실제 피드백(2026-09-08) - 목록의
// 읽기전용 별점 표시(★/☆ 문자 자체를 바꾸는 방식)와 똑같이, 색뿐 아니라
//  모양(채움/테두리)도 함께 바꿔서 테마와 무관하게 항상 구분되게 한다.
function setReviewStars(value) {
  reviewSelectedRating = value;
  reviewStarsEl.querySelectorAll('.review-star').forEach((btn) => {
    const on = Number(btn.dataset.value) <= value;
    btn.classList.toggle('active', on);
    btn.textContent = on ? '★' : '☆';
  });
}
reviewStarsEl.querySelectorAll('.review-star').forEach((btn) => {
  btn.addEventListener('click', () => setReviewStars(Number(btn.dataset.value)));
});
reviewPromoteCheckboxEl.addEventListener('change', () => {
  reviewPromoteFieldsEl.classList.toggle('hidden', !reviewPromoteCheckboxEl.checked);
});

function prefillReviewForm() {
  const uid = currentUser.uid;
  reviewPromoteLabelEl.classList.toggle('hidden', isStreamerVerifiedUser);
  reviewPromoteFieldsEl.classList.toggle('hidden', !reviewPromoteCheckboxEl.checked || isStreamerVerifiedUser);
  const existing = myReviewPublicId ? latestReviewsVal[myReviewPublicId] : null;
  if (existing) {
    setReviewStars(existing.rating || 0);
    reviewTextInputEl.value = existing.text || '';
    submitReviewBtnEl.textContent = '수정하기';
    if (!isStreamerVerifiedUser && existing.nickname && existing.soopId) {
      reviewPromoteCheckboxEl.checked = true;
      reviewPromoteFieldsEl.classList.remove('hidden');
      reviewPromoteNicknameEl.value = existing.nickname;
      reviewPromoteSoopIdEl.value = existing.soopId;
    }
  }
}

// 후기 작성은 이제 엔딩화면 안에서만 노출되는 폼이라(2026-09-09), "엔딩을
//  달성했는가"는 그 화면에 있다는 사실 자체로 이미 보장된다 - 별도 자격
//  조건을 두지 않고 항상 채워서 보여준다.
function setupReviewForm() {
  if (!currentUser) return;
  reviewFormWrapEl.classList.remove('hidden');
  prefillReviewForm();
}

submitReviewBtnEl.addEventListener('click', async () => {
  if (reviewSelectedRating < 1) return showToast('별점을 선택해주세요.');
  const text = reviewTextInputEl.value.trim();
  if (!text) return showToast('후기 내용을 입력해주세요.');

  const payload = { rating: reviewSelectedRating, text };
  const promote = reviewPromoteCheckboxEl.checked && !isStreamerVerifiedUser;
  if (promote) {
    const nickname = reviewPromoteNicknameEl.value.trim();
    const soopId = reviewPromoteSoopIdEl.value.trim().toLowerCase();
    if (!nickname) return showToast('닉네임을 입력해주세요.');
    if (!/^[a-z0-9]{2,20}$/.test(soopId)) return showToast('SOOP 아이디는 영문 소문자/숫자 2~20자로 입력해주세요.');
    payload.promoteBroadcast = true;
    payload.nickname = nickname;
    payload.soopId = soopId;
  }

  submitReviewBtnEl.disabled = true;
  try {
    const result = await submitLifeGameReviewFn(payload);
    subscribeReviewsRealtime();
    showToast('후기가 등록됐어요. 감사합니다!');
    reviewFormHintEl.textContent = '';
    if (isAdminUser) {
      // 관리자는 매번 새 후기를 남기는 것이므로(같은 후기를 "수정"하는 게
      // 아님) 폼을 비워 바로 다음 스트리머 후기를 이어서 쓸 수 있게 한다.
      setReviewStars(0);
      reviewTextInputEl.value = '';
      reviewPromoteCheckboxEl.checked = false;
      reviewPromoteFieldsEl.classList.add('hidden');
      reviewPromoteNicknameEl.value = '';
      reviewPromoteSoopIdEl.value = '';
    } else {
      submitReviewBtnEl.textContent = '수정하기';
    }
    if (result.data && result.data.promoteRequested) {
      showStreamerVerifyLoading();
      requestStreamerVerificationFn({ nickname: payload.nickname, soopId: payload.soopId, source: 'life-game' })
        .then((verifyResult) => {
          const verification = verifyResult && verifyResult.data || {};
          reviewFormHintEl.textContent = '후기와 스트리머 인증 신청이 접수됐어요. SOOP 쪽지 인증을 완료해주세요.';
          if (verification.action === 'pending') {
            showStreamerVerifyPending(verification.nickname || payload.nickname, verification.isSwitch,
              verification.verificationCode, verification.verificationCodeExpiresAt, verification.noteEligible);
          } else if (verification.action === 'auto-approved') {
            closeStreamerVerifyModal();
            reviewFormHintEl.textContent = '후기가 등록됐고, 스트리머 인증도 자동 완료됐어요.';
          } else if (verification.action === 'already-verified') {
            closeStreamerVerifyModal();
            reviewFormHintEl.textContent = '후기가 등록됐고, 이 계정은 이미 스트리머 인증이 완료돼 있어요.';
          } else if (verification.action === 'switch') {
            closeStreamerVerifyModal();
            completeAccountSwitch(verification.customToken).catch((e) => {
              console.error('스트리머 계정 전환 실패:', e);
              showToast('계정 전환 중 오류가 발생했습니다: ' + (e.message || e));
            });
          }
        })
        .catch((e) => {
          console.error('자동 스트리머 인증 신청 실패:', e);
          streamerVerifyLoading.textContent = '후기는 저장됐지만 인증 신청 상태를 확인하지 못했어요. 잠시 후 닫고 인증 메뉴에서 상태를 확인해주세요.';
        });
    }
  } catch (e) {
    console.error('후기 등록 실패:', e);
    showToast('후기 등록에 실패했어요: ' + (e.message || e));
  } finally {
    submitReviewBtnEl.disabled = false;
  }
});

// 공개 파일의 후기에는 서버가 대조한 인증 결과(verified)가 들어 있다 - 후기마다 RTDB 조회 없음.
function verifiedReviewBadgeHtml(e) {
  const v = e.verified;
  const station = 'https://www.sooplive.com/station/' + encodeURIComponent((v && v.soopId) || e.soopId || '');
  if (v) return '<a class="review-profile-badge verified" href="' + station + '" target="_blank" rel="noopener noreferrer">✅ ' + escapeHtml(v.nickname || e.nickname) + '</a>';
  return '<a class="review-profile-badge pending" href="' + station + '" target="_blank" rel="noopener noreferrer">⏳ ' + escapeHtml(e.nickname) + ' (인증 대기중)</a>';
}
async function reviewProfileBadgeHtml(uid, nickname, soopId) {
  try {
    //  공개 후기에는 작성자 UID가 들어가지 않으므로, 신청 당시의 SOOP ID/닉네임과
    // UID가 없는 공개 인증 미러만 대조한다.
    const q = soopId
      ? query(ref(sharedDb, 'streamerVerificationsPublic'), orderByChild('soopId'), equalTo(soopId))
      : query(ref(sharedDb, 'streamerVerificationsPublic'), orderByChild('nickname'), equalTo(nickname));
    const snap = await get(q);
    if (snap.exists()) {
      let verified = null;
      snap.forEach((child) => { verified = child.val(); });
      const station = 'https://www.sooplive.com/station/' + encodeURIComponent(verified.soopId || '');
      return '<a class="review-profile-badge verified" href="' + station + '" target="_blank" rel="noopener noreferrer">✅ ' + escapeHtml(verified.nickname || nickname) + '</a>';
    }
  } catch (e) {
    console.error('프로필 인증 상태 확인 실패:', e);
  }
  // 인증 대기중이어도 신청 시 입력한 soopId로 방송국 링크는 바로 열 수 있게
  //  한다(2026-09-09, 사용자 지시) - 인증 배지(✅ 여부)만 실제 승인 여부를
  //  따라가고, 링크 자체는 인증 상태와 무관하게 항상 동작.
  const pendingStation = 'https://www.sooplive.com/station/' + encodeURIComponent(soopId || '');
  return '<a class="review-profile-badge pending" href="' + pendingStation + '" target="_blank" rel="noopener noreferrer">⏳ ' + escapeHtml(nickname) + ' (인증 대기중)</a>';
}

async function renderReviewList(val) {
  latestReviewsVal = val;
  const entries = Object.keys(val).map((publicId) => Object.assign({ publicId }, val[publicId]));
  if (!entries.length) {
    reviewSummaryEl.textContent = '아직 등록된 후기가 없어요. 첫 번째 후기를 남겨보세요!';
    reviewListEl.innerHTML = '';
  } else {
    const avg = entries.reduce((sum, e) => sum + (e.rating || 0), 0) / entries.length;
    reviewSummaryEl.textContent = '★ ' + avg.toFixed(1) + ' · ' + entries.length + '개의 후기';
    entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const cards = await Promise.all(entries.slice(0, 30).map(async (e) => {
      const stars = '★'.repeat(e.rating || 0) + '☆'.repeat(5 - (e.rating || 0));
      const badge = !e.soopId ? '' : (e.verified !== undefined ? verifiedReviewBadgeHtml(e) : await reviewProfileBadgeHtml(e.publicId, e.nickname, e.soopId));
      const isMine = e.publicId === myReviewPublicId;
      let actions = isMine
        ? '<button type="button" class="review-delete-own-btn" data-public-id="' + e.publicId + '">삭제</button>'
        : '<button type="button" class="review-report-btn" data-public-id="' + e.publicId + '">신고</button>';
      if (isAdminUser && !isMine) {
        actions += '<button type="button" class="review-admin-delete-btn" data-public-id="' + e.publicId + '">관리자 삭제</button>';
      }
      return '<div class="review-card">' +
        '<div class="review-card-head"><span class="review-stars-readonly">' + stars + '</span>' +
        '<span class="review-row-actions">' + actions + '</span></div>' +
        '<p class="review-text">' + escapeHtml(e.text || '') + '</p>' +
        badge +
        '</div>';
    }));
    reviewListEl.innerHTML = cards.join('');

    reviewListEl.querySelectorAll('.review-delete-own-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await deleteLifeGameReviewFn({ reviewPublicId: btn.dataset.publicId });
          subscribeReviewsRealtime();
          myReviewPublicId = null;
          showToast('후기를 삭제했어요.');
          reviewTextInputEl.value = '';
          setReviewStars(0);
          reviewPromoteCheckboxEl.checked = false;
          reviewPromoteFieldsEl.classList.add('hidden');
          submitReviewBtnEl.textContent = '후기 남기기';
        } catch (e) {
          console.error('후기 삭제 실패:', e);
          showToast('삭제에 실패했어요: ' + (e.message || e));
          btn.disabled = false;
        }
      });
    });
    reviewListEl.querySelectorAll('.review-report-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await reportLifeGameReviewFn({ reviewPublicId: btn.dataset.publicId });
          showToast('신고가 접수됐어요.');
        } catch (e) {
          console.error('후기 신고 실패:', e);
          showToast('신고에 실패했어요: ' + (e.message || e));
          btn.disabled = false;
        }
      });
    });
    reviewListEl.querySelectorAll('.review-admin-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('이 후기를 삭제할까요? 되돌릴 수 없습니다.')) return;
        btn.disabled = true;
        try {
          await adminDeleteLifeGameReviewFn({ reviewPublicId: btn.dataset.publicId });
        } catch (e) {
          console.error('관리자 후기 삭제 실패:', e);
          alert('삭제에 실패했어요: ' + (e.message || e));
          btn.disabled = false;
        }
      });
    });
  }
}

// 후기도 일반 방문자는 공개 파일만 읽는다(인증 배지 포함). 관리자·직접 쓴 뒤·파일 없음일 때만 실시간.
let reviewsRealtimeOn = false;
function subscribeReviewsRealtime() {
  if (reviewsRealtimeOn) return;
  reviewsRealtimeOn = true;
  onValue(ref(db, 'lifeGame/reviewsPublic'), (snap) => {
    const val = snap.val() || {};
    renderReviewList(val);
    if (isAdminUser) {
      renderAdminReviewList(val);
      renderAdminReviewReports(latestReviewReportsVal, val);
    }
  }, (err) => {
    console.error('후기 목록 읽기 실패:', err);
    reviewSummaryEl.textContent = '후기를 불러올 수 없습니다.';
  });
}
fetchLifeMeta().then((meta) => {
  if (reviewsRealtimeOn) return;
  if (meta && meta.reviews) renderReviewList(meta.reviews);
  else subscribeReviewsRealtime();
});

function openJoinMultiplayerModal(hostUid, hostName) {
  mpPendingJoinHostUid = hostUid;
  mpPendingJoinHostName = hostName;
  joinMultiplayerHostName.textContent = hostName;
  joinMultiplayerNicknameInput.value = '';
  joinMultiplayerModal.classList.remove('hidden');
}
closeJoinMultiplayerBtn.addEventListener('click', () => joinMultiplayerModal.classList.add('hidden'));

joinMultiplayerSubmitBtn.addEventListener('click', async () => {
  const nickname = joinMultiplayerNicknameInput.value.trim();
  if (!/^[가-힣]{1,6}$/.test(nickname)) {
    alert('닉네임은 한글 1~6자로 입력해주세요.');
    return;
  }
  joinMultiplayerSubmitBtn.disabled = true;
  try {
    const res = await joinMultiplayerSessionFn({ hostPublicId: mpPendingJoinHostUid, nickname });
    joinMultiplayerModal.classList.add('hidden');
    if (res.data.showAd) {
      joinAdModal.classList.remove('hidden');
    } else {
      await enterParticipantMode(mpPendingJoinHostUid, mpPendingJoinHostName);
    }
  } catch (e) {
    console.error('참가 실패:', e);
    alert('참가하지 못했어요: ' + (e.message || e));
  } finally {
    joinMultiplayerSubmitBtn.disabled = false;
  }
});

closeJoinAdBtn.addEventListener('click', async () => {
  joinAdModal.classList.add('hidden');
  await enterParticipantMode(mpPendingJoinHostUid, mpPendingJoinHostName);
});

//  ------------------------------------------------------------
// 참가자 모드 - #gameSection을 재사용하되, 선택지는 제출이 아니라 투표를
// 기록하고, 구간 진행은 호스트의 multiplayerSessions 구독으로만 반영된다
//  (호스트가 다음 구간으로 넘어가면 참가자 화면도 자동으로 따라간다).
//  ------------------------------------------------------------
async function enterParticipantMode(hostUid, hostName) {
  mpParticipantMode = true;
  mpParticipantHostUid = hostUid;
  setGameSeriesEmoteRoom(hostUid);
  mpMyLastVoteChoiceId = null;
  mpMyLastVoteStageId = null;
  document.body.classList.add('mp-participant-mode');
  mpHostPanel.classList.add('hidden');
  mpParticipantBanner.classList.remove('hidden');
  mpParticipantHostLabel.textContent = '🙋 ' + hostName + '님의 게임에 참가중';
  await fadeOut([searchSection, reviewSection, nameSection, resumeSection, mainHeader]);
  fadeIn([gameSection, worldStatePanel]);

  if (mpParticipantUnsub) mpParticipantUnsub();
  mpParticipantUnsub = onValue(ref(db, 'lifeGame/multiplayerSessionsPublic/' + hostUid), (snap) => {
    const val = snap.val();
    if (!val) {
      alert('게임이 종료됐어요.');
      leaveParticipantMode();
      return;
    }
    renderStatBars(statBars, val.stats || {});
    //  호스트가 고른 선택지 표시(2026-08-24, 사용자 지시 - "호스트가 선택지
    // 결정후에... 참여자에게도 적용시켜 어떤 선택지를 결정했는지 알게해줘") +
    //  "다음" 버튼을 눌렀을 때만 다음 나이로 전환되는 페이드 애니메이션도
    // 참가자에게 적용(같은 지시). stage.id가 바뀐 경우에만 페이드 전환하고,
    // 같은 stage에서 selectedChoiceId만 새로 생긴 경우(호스트가 방금
    //  골랐지만 아직 "다음"은 안 누른 상태)엔 화면을 다시 그리지 않고 즉시
    // 불투명화만 적용한다 - 호스트 쪽 markSelectedChoice와 동일한 타이밍.
    const newStageId = val.stage && val.stage.id;
    const stageChanged = !mpParticipantCurrentStage || newStageId !== mpParticipantCurrentStage.id;
    if (stageChanged) {
      fadeToParticipantStage(val.stage, val.selectedChoiceId || null);
    } else {
      applyParticipantSelectionDimming(val.selectedChoiceId || null);
    }
  }, (err) => {
    console.error('참가자 구독 실패:', err);
  });

  // 참가자 화면에도 투표 수 표시(2026-08-24, 사용자 지시 - "참가자 화면에서도
  // 다음으로 넘어가기 전까지 투표수 보이게 해줘") - 호스트와 같은
  //  multiplayerVotes/{hostUid} 전체를 구독해, 지금 보고 있는 stage.id 기준으로만
  // 배지를 뽑아 보여준다. 호스트 쪽과 달리 "얼려두기"가 필요 없다 - 참가자
  //  화면엔 결과 확인 대기 단계가 없어서, 다음 나이로 넘어가는 순간 stage.id가
  // 바뀌며 choiceList 자체가 다시 그려지므로 이전 투표 수는 자연스럽게 사라진다.
  if (mpParticipantVotesUnsub) mpParticipantVotesUnsub();
  mpParticipantVotesUnsub = onValue(ref(db, 'lifeGame/multiplayerVotesPublic/' + hostUid), (snap) => {
    mpParticipantLatestVotes = snap.val() || {};
    renderParticipantVoteBadges();
  });
}

function renderParticipantVoteBadges() {
  if (!mpParticipantCurrentStage) return;
  const votesForStage = mpParticipantLatestVotes[mpParticipantCurrentStage.id] || {};
  const countByChoiceId = {};
  Object.values(votesForStage).forEach((choiceId) => {
    countByChoiceId[choiceId] = (countByChoiceId[choiceId] || 0) + 1;
  });
  Array.from(choiceList.children).forEach((el) => {
    const cid = el.dataset && el.dataset.choiceId;
    if (!cid) return;
    const existingBadge = el.querySelector('.mp-vote-count');
    if (existingBadge) existingBadge.remove();
    const count = countByChoiceId[cid] || 0;
    if (count > 0) {
      const badge = document.createElement('span');
      badge.className = 'mp-vote-count';
      badge.textContent = count + '표';
      el.appendChild(badge);
    }
  });
}

// 페이드아웃-인 전환(2026-08-24, 사용자 지시 - "호스트가 다음 버튼을 누르면
// 페이드아웃-인 애니메이션을 참여자에게도 적용해줘") - 호스트용 fadeToStage와
// 완전히 같은 타이밍·트랜지션(#stageContent, FADE_MS/SWAP_BUFFER_MS)을
//  그대로 재사용하되, 안에서 부르는 렌더 함수만 renderParticipantStage로
// 바꾼 참가자 전용 버전이다 - 호스트 쪽 fadeToStage/renderStage는 그대로
//  두고 건드리지 않는다.
function fadeToParticipantStage(stage, selectedChoiceId) {
  stageContent.style.transition = 'none';
  stageContent.style.opacity = '1';
  void stageContent.offsetWidth;
  stageContent.style.transition = 'opacity ' + FADE_MS + 'ms ease';
  stageContent.style.opacity = '0';
  setTimeout(() => {
    renderParticipantStage(stage, selectedChoiceId);
    void stageContent.offsetWidth;
    stageContent.style.opacity = '1';
  }, FADE_MS + SWAP_BUFFER_MS);
}

// 호스트가 고른 선택지를 참가자 화면에서도 불투명화(2026-08-24, 사용자
//  지시) - 호스트 쪽 markSelectedChoice와 동일한 방식(고른 것만 100%, 나머지
// 30%)이되, 다음 나이로 넘어가기 전까지는 더 이상 투표해도 의미가 없으므로
// 버튼도 함께 비활성화한다(주사위 굴리기 버튼 포함). selectedChoiceId가
//  null이면(아직 호스트가 고르지 않았거나 새 나이로 넘어가 초기화된 상태)
//  원래대로 되돌린다.
function applyParticipantSelectionDimming(selectedChoiceId) {
  Array.from(choiceList.children).forEach((el) => {
    if (el.dataset && el.dataset.choiceId) {
      el.style.opacity = selectedChoiceId ? (el.dataset.choiceId === selectedChoiceId ? '1' : '0.3') : '';
      el.disabled = !!selectedChoiceId;
    } else if (el.classList && el.classList.contains('dice-btn')) {
      el.disabled = !!selectedChoiceId;
    }
  });
}

function renderParticipantStage(stage, selectedChoiceId) {
  if (!stage) return;
  mpParticipantCurrentStage = stage;
  if (stage.id !== mpMyLastVoteStageId) {
    mpMyLastVoteChoiceId = null;
    mpMyLastVoteStageId = stage.id;
  }
  stageName.textContent = stage.name;
  stageAge.textContent = stage.ageRange;
  storyText.textContent = stage.intro || '';
  choiceList.innerHTML = '';
  resultBox.classList.add('hidden');
  eventSceneImage.classList.add('hidden');
  nextBtn.classList.add('hidden');

  (stage.choices || []).forEach((choice) => {
    const btn = document.createElement('button');
    btn.className = 'choice-btn mp-vote-btn';
    btn.dataset.choiceId = choice.id;
    btn.textContent = (stage.random ? '🎲 ' : '') + choice.text;
    if (choice.id === mpMyLastVoteChoiceId) btn.classList.add('mp-my-vote');
    btn.addEventListener('click', () => voteForChoice(stage.id, choice.id));
    choiceList.appendChild(btn);
  });

  if (stage.random) {
    // 참가자 쪽 "주사위 굴리기"(2026-08-24, 사용자 지시 - "참가자도 투표용으로
    // 주사위굴리기 가능하게 해줘") - 위 미리보기 선택지 중 하나를 무작위로 골라
    //  그걸 내 투표로 기록한다. 실제 결과에는 영향이 없다(호스트의 rollDice로만
    //  정해짐, 참가자 화면은 onValue 구독으로 자동 갱신) - 어느 쪽을 직접 눌러
    //  투표하든, 주사위로 무작위로 뽑아 투표하든 결과는 똑같이 표시용 집계일
    // 뿐이라는 원칙은 그대로다.
    const rollBtn = document.createElement('button');
    rollBtn.className = 'dice-btn';
    rollBtn.textContent = '🎲 주사위 굴려서 투표하기';
    rollBtn.addEventListener('click', () => {
      const choices = stage.choices || [];
      if (!choices.length) return;
      diceOverlay.classList.remove('hidden');
      setTimeout(() => {
        diceOverlay.classList.add('hidden');
        const picked = choices[Math.floor(Math.random() * choices.length)];
        voteForChoice(stage.id, picked.id);
      }, 1200);
    });
    choiceList.appendChild(rollBtn);
    const hint = document.createElement('p');
    hint.className = 'dice-hint';
    hint.textContent = '실제 결과는 방장이 굴리는 주사위로 정해져요. 위 선택지를 직접 눌러 투표하거나, 이 버튼으로 무작위로 투표할 수 있어요.';
    choiceList.appendChild(hint);
  }
  renderParticipantVoteBadges();
  applyParticipantSelectionDimming(selectedChoiceId || null);
}

async function voteForChoice(stageId, choiceId) {
  if (!mpParticipantHostUid || !currentUser) return;
  mpMyLastVoteChoiceId = choiceId;
  Array.from(choiceList.children).forEach((el) => {
    if (el.dataset && el.dataset.choiceId) el.classList.toggle('mp-my-vote', el.dataset.choiceId === choiceId);
  });
  try {
    await submitMultiplayerVoteFn({ hostPublicId: mpParticipantHostUid, stageId, choiceId });
  } catch (e) {
    console.error('투표 실패:', e);
  }
}

function leaveParticipantMode() {
  // 참가자가 나가면 호스트 화면에서도 곧바로 갱신되게(2026-08-24, 사용자
  // 지시) - participants에서 스스로를 빼는 건 클라이언트 쓰기 권한이 없어
  // (multiplayerSessions는 Cloud Function만 쓸 수 있음) 서버 함수를 호출한다.
  // 게임이 이미 끝나 세션이 사라진 경우(엔딩 도달로 이 함수가 호출된 경우)엔
  //  그냥 left:false로 조용히 끝나므로 매번 호출해도 안전하다.
  if (mpParticipantHostUid) {
    leaveMultiplayerSessionFn({ hostPublicId: mpParticipantHostUid }).catch((e) => console.error('나가기 처리 실패:', e));
  }
  if (mpParticipantUnsub) { mpParticipantUnsub(); mpParticipantUnsub = null; }
  if (mpParticipantVotesUnsub) { mpParticipantVotesUnsub(); mpParticipantVotesUnsub = null; }
  mpParticipantLatestVotes = {};
  mpParticipantCurrentStage = null;
  mpParticipantMode = false;
  mpParticipantHostUid = null;
  setGameSeriesEmoteRoom('public');
  document.body.classList.remove('mp-participant-mode');
  mpParticipantBanner.classList.add('hidden');
  closeWorldStatePanel();
  fadeOut([gameSection, worldStatePanel]).then(() => {
    fadeIn([searchSection, reviewSection, mainHeader]);
  });
}
mpLeaveBtn.addEventListener('click', leaveParticipantMode);

//  로그인이 확정되면(익명 포함) 호스트 리스너를 한 번 걸어둔다 - 세션이 없는
// 상태에서도 구독 자체는 걸려 있어야, 게임 시작/이어하기 이후 언제 토글을
//  켜도(또는 이미 켜진 채로 시작해도) 곧바로 패널이 반영된다.
onAuthStateChanged(auth, (user) => {
  if (user) attachMultiplayerHostListeners();
});

