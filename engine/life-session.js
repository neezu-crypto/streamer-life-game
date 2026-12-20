// 스트리머 인생게임 - 게임 대본·판정 엔진. © 스트리머 게임시리즈 운영자. 무단 복제·재배포 금지.
// 이 파일은 scripts/build-engine.js가 만든 사본입니다. 직접 고치지 마세요.
import __dep0 from './life-engine.js';
const module = { exports: {} };
const exports = module.exports;
const require = (name) => { const m = ({ './life-engine': __dep0 })[name]; if (!m) throw new Error('module not bundled: ' + name); return m; };
// 인생게임 한 판 진행기 (브라우저·서버 공용) - 2026-12-21.
// functions/index.js의 startPlaythrough·submitChoice·rollDice·sellStock·
// sellLifeGameInvestmentProperty·sellLifeGameInterestInvestment·craftDiyItem·
// sellDiyItem 본문에서 인증·DB를 뺀 판정만 옮겼다.
//
// 모든 행동은 actions 배열에 그대로 남는다. 서버는 seed + world + actions로
// replaySession()을 돌려 같은 결과가 나오는지 확인한 뒤에만 공용 값에 반영한다.
// 그래서 판정에 쓰는 외부 값(주가·세계관·멀티플레이 투표·시각)은 전부 행동 기록이나
// world 스냅샷에 담고, 엔진 밖에서 Math.random/Date.now를 쓰지 않는다.
'use strict';
const { createEngine, seededRng, EngineError, clampStat, GAME_DATA } = require('./life-engine');

const SESSION_VERSION = 1;
const INVESTMENT_PRINCIPAL_WON = 10000000;
const MAX_DIY_CRAFTS_PER_TURN = 5;
const VEHICLE_REPORT_RECOVERY_MIN = 0.15;
const VEHICLE_REPORT_RECOVERY_MAX = 0.65;

function fail(code, message, details) { throw new EngineError(code, message, details); }
function arr(v) { return Array.isArray(v) ? v : []; }

// world: 판 시작 때 정적 파일에서 읽은 공용 값 스냅샷.
//   { worldState, occupationGauge, stockInvestorCount, prankSetters, streamerNames }
function createSession(opts) {
  const seed = opts.seed >>> 0;
  const world = opts.world || {};
  const rng = seededRng(seed);
  const actions = [];
  const effects = [];
  let currentAction = null;
  let play = null;
  let clock = 0;

  const io = {
    worldState: async () => world.worldState || {},
    occupationGauge: async () => world.occupationGauge || {},
    stockInvestorCount: async () => (typeof world.stockInvestorCount === 'number' ? world.stockInvestorCount : 0),
    prankSetters: async () => arr(world.prankSetters),
    streamerNames: async () => arr(world.streamerNames),
    multiplayer: async () => (currentAction && currentAction.mp) || null,
    // 보유 종목 가격을 판 안에서만 움직이고, 종목별 누적 비율을 모아 둔다.
    applyStockRatio: async (stockId, ratio) => {
      const asset = arr(play && play.assets).find((a) => a && a.id === stockId && a.type === 'stock');
      if (!asset) return null;
      const base = typeof asset.currentPrice === 'number' ? asset.currentPrice : asset.buyPrice;
      effects.push({ type: 'stockRatio', stockId, ratio, at: clock });
      return Math.max(1, Math.round(base * ratio));
    },
    effect: (e) => { effects.push(Object.assign({ at: clock }, e)); }
  };
  const engine = createEngine({ rng, now: () => clock, io });
  const { STAGES } = GAME_DATA;

  function record(action) {
    if (typeof action.at !== 'number') fail('invalid-argument', '행동 시각이 없습니다.');
    if (action.at < clock) fail('invalid-argument', '행동 시각이 거꾸로입니다.');
    clock = action.at;
    actions.push(action);
    currentAction = action;
  }
  function requirePlay() {
    if (!play) fail('failed-precondition', '진행 중인 판이 없습니다.');
    if (play.completed) fail('failed-precondition', '이미 끝난 판입니다.');
    return STAGES[play.stageIndex];
  }

  async function start(a) {
    if (play) fail('failed-precondition', '이미 시작한 판입니다.');
    record(Object.assign({ type: 'start' }, a));
    delete actions[actions.length - 1].isAdmin;
    const streamerName = String(a.streamerName || '').trim().slice(0, engine.MAX_NAME_LEN);
    if (!streamerName) fail('invalid-argument', '이름을 입력해주세요.');
    const stats = engine.freshStats();
    const currentIntroId = engine.pickIntroId(STAGES[0]);
    const worldStateRates = await engine.fetchWorldStateRates();
    const visibleChoiceIds = engine.pickVisibleChoiceIds(STAGES[0].choices, { introId: currentIntroId, locationId: engine.DEFAULT_LOCATION.id, worldStateRates });
    play = {
      streamerName,
      streamerId: a.streamerId || null,
      stats,
      stageIndex: 0,
      visibleChoiceIds,
      currentIntroId,
      healthConditions: [], familyMembers: [], acquaintances: [], assets: [],
      cashHoldings: 0, talents: [], hobbies: [], preferenceTargets: {},
      sickStreak: 0, insuranceUnpaidYears: 0, choiceLog: [], completed: false,
      multiplayerEnabled: !!a.multiplayerEnabled,
      startedAt: clock
    };
    effects.push({ type: 'statStarted', at: clock });
    return {
      stats, healthConditions: [], familyMembers: [], acquaintances: [], assets: [], cashHoldings: 0,
      talents: [], hobbies: [], currentOccupation: null, currentLocation: engine.DEFAULT_LOCATION, currentRoute: null,
      stage: engine.publicStage(STAGES[0], visibleChoiceIds, currentIntroId, [], !!a.isAdmin)
    };
  }

  // 기존 서버 판 이어받기(2026-12-21 전환). 서버의 lifeGame/playthroughs/{uid}를 한 번 읽어
  // 그대로 시작점으로 삼는다. 서버는 보고 때 이 값이 서버에 남은 기록과 같은지 대조한다.
  async function importPlay(a) {
    if (play) fail('failed-precondition', '이미 시작한 판입니다.');
    if (!a.play || a.play.completed) fail('invalid-argument', '이어받을 판이 없습니다.');
    record({ type: 'import', at: a.at, play: a.play });
    play = JSON.parse(JSON.stringify(a.play));
    return resumeView(!!a.isAdmin);
  }

  // 화면을 다시 그릴 때 쓰는 상태(서버 resumePlaythrough 응답과 같은 모양).
  function resumeView(isAdmin) {
    if (!play) fail('not-found', '이어할 인생이 없습니다.');
    const base = {
      streamerName: play.streamerName,
      stats: play.stats,
      healthConditions: arr(play.healthConditions),
      familyMembers: arr(play.familyMembers),
      acquaintances: arr(play.acquaintances),
      assets: arr(play.assets),
      cashHoldings: play.cashHoldings || 0,
      talents: arr(play.talents),
      hobbies: arr(play.hobbies)
    };
    if (play.completed) {
      return Object.assign(base, {
        completed: true,
        ending: play.ending,
        choiceHistory: engine.buildChoiceHistory(play.choiceLog),
        occupationHistory: engine.buildOccupationHistory(play.choiceLog),
        locationHistory: engine.buildLocationHistory(play.choiceLog),
        galleryEntryId: play.galleryEntryId || null
      });
    }
    const stage = STAGES[play.stageIndex];
    const choiceLog = arr(play.choiceLog);
    const locationHistory = engine.buildLocationHistory(choiceLog);
    const routeState = engine.buildRouteState(choiceLog, play.stageIndex);
    const occupationHistory = engine.buildOccupationHistory(choiceLog);
    return Object.assign(base, {
      completed: false,
      currentOccupation: engine.resolveEffectiveOccupation(occupationHistory, routeState.activeRoute),
      currentLocation: engine.resolveCurrentLocation(locationHistory),
      currentRoute: routeState.activeRoute ? { id: routeState.activeRoute.id, label: routeState.activeRoute.label } : null,
      stage: engine.publicStage(stage, play.visibleChoiceIds, play.currentIntroId, arr(play.healthConditions), !!isAdmin)
    });
  }

  async function runChoice(stage, choice, isAdmin) {
    const out = await engine.applyChoice(play, stage, choice, { isAdmin: !!isAdmin });
    play = out.play;
    return out;
  }

  async function choose(a) {
    const stage = requirePlay();
    record(Object.assign({ type: 'choose' }, a));
    const choiceId = a.choiceId;
    if (!choiceId) fail('invalid-argument', 'choiceId가 필요합니다.');
    if (stage.random) fail('failed-precondition', '이 구간은 직접 고를 수 없습니다.');
    const choice = (String(choiceId).startsWith('treat:') || choiceId === 'farewell:pet')
      ? engine.resolveSyntheticChoice(choiceId, arr(play.healthConditions), arr(play.assets).some((x) => x.id === 'insurance'))
      : engine.findChoiceById(stage, choiceId);
    if (!choice) fail('invalid-argument', '유효하지 않은 선택지입니다.');
    if (play.visibleChoiceIds && play.visibleChoiceIds.length && !play.visibleChoiceIds.includes(choiceId)) {
      fail('invalid-argument', '지금 화면에 없는 선택지입니다.');
    }
    // 모달을 여는 선택지는 판을 바꾸지 않는다(행동 기록에는 남지만 재계산 결과가 같다).
    if (choice.opensCraftModal) {
      const diyCraftCount = Number(play.diyCraftStageIndex) === Number(play.stageIndex) ? Math.max(0, Number(play.diyCraftCount) || 0) : 0;
      return { opensCraftModal: true, craftProducts: GAME_DATA.DIY_CRAFT_PRODUCTS, diyCraftCount, diyCraftLimit: MAX_DIY_CRAFTS_PER_TURN };
    }
    if (choice.opensPropertySaleModal) {
      const properties = arr(play.assets)
        .filter((x) => x && x.type === 'realestate' && String(x.id).startsWith('investment-property-'))
        .map((x) => ({ id: x.id, label: x.label, buyPrice: x.buyPrice, currentPrice: x.currentPrice }));
      if (!properties.length) fail('failed-precondition', '판매할 투자 부동산이 없습니다.');
      return { opensPropertySaleModal: true, properties };
    }
    if (choice.opensInterestInvestmentSaleModal) {
      const investments = arr(play.assets)
        .filter((x) => x && String(x.id).startsWith('interest-investment-'))
        .map((x) => ({ id: x.id, label: x.label, principalWon: x.principalWon, interestRatePerTurn: x.interestRatePerTurn }));
      if (!investments.length) fail('failed-precondition', '판매할 투자 예금상품이 없습니다.');
      return { opensInterestInvestmentSaleModal: true, investments };
    }
    let effectiveChoice = choice;
    if (choice.requiresStockPurchase) {
      // 매수 가격은 브라우저가 주식시장 정적 파일에서 읽어 행동 기록(price)에 남긴다.
      // 서버는 보고 때 이 가격이 실제 시세와 크게 다르지 않은지 따로 확인한다.
      const { stockId, stockName, price, frozen } = a;
      if (!stockId || !stockName) fail('invalid-argument', '투자할 종목을 선택해주세요.');
      if (arr(play.assets).some((x) => x.id === stockId)) fail('failed-precondition', '이미 보유 중인 종목입니다.', { reason: 'already-held' });
      if (typeof price !== 'number' || !(price > 0)) fail('invalid-argument', '존재하지 않는 종목입니다.');
      if (frozen) fail('failed-precondition', '거래 정지(동결) 중인 종목은 매수할 수 없습니다.', { reason: 'stock-frozen' });
      const cashUnit = engine.cashUnitForAge(play.stageIndex);
      const cost = Math.round(INVESTMENT_PRINCIPAL_WON / cashUnit);
      if ((play.cashHoldings || 0) < cost * cashUnit) fail('failed-precondition', '보유 현금이 부족해서 투자할 수 없습니다.', { reason: 'insufficient-cash' });
      effectiveChoice = Object.assign({}, choice, {
        deltas: { wealth: -cost },
        result: stockName + ' 주식을 매수했다. 앞으로의 향방이 궁금해진다.',
        addAsset: { id: stockId, label: stockName, type: 'stock', buyPrice: price, buyAge: play.stageIndex, currentPrice: price }
      });
      effects.push({ type: 'stockBuy', stockId, price, at: clock });
    }
    return runChoice(stage, effectiveChoice, a.isAdmin);
  }

  async function roll(a) {
    const stage = requirePlay();
    record(Object.assign({ type: 'roll' }, a || {}));
    if (!stage.random) fail('failed-precondition', '이 구간은 주사위가 아니라 직접 골라야 합니다.');
    const pool = play.visibleChoiceIds && play.visibleChoiceIds.length
      ? stage.choices.filter((c) => play.visibleChoiceIds.includes(c.id))
      : stage.choices;
    const choice = pool[Math.floor(rng() * pool.length)];
    const outcome = await runChoice(stage, choice, a && a.isAdmin);
    return Object.assign({ choiceId: choice.id, choiceText: choice.text }, outcome);
  }

  // 매도 가격은 판 안에서 움직인 asset.currentPrice를 쓴다(재계산 가능하게).
  function sellStock(a) {
    requirePlay();
    record(Object.assign({ type: 'sellStock' }, a));
    if (play.stageIndex % 5 !== 0) fail('failed-precondition', '5의 배수 나이에만 주식을 매도할 수 있습니다.');
    const assets = arr(play.assets);
    const asset = assets.find((x) => x.id === a.stockId && x.type === 'stock');
    if (!asset) fail('invalid-argument', '보유하지 않은 종목입니다.');
    const sellPrice = typeof asset.currentPrice === 'number' ? asset.currentPrice : asset.buyPrice;
    const ratio = sellPrice / asset.buyPrice;
    const profitWon = Math.round(INVESTMENT_PRINCIPAL_WON * (ratio - 1)) * 5;
    const payoutWon = INVESTMENT_PRINCIPAL_WON + profitWon;
    const cashUnit = engine.cashUnitForAge(play.stageIndex);
    const wealthDelta = Math.round(payoutWon / cashUnit);
    const stats = Object.assign({}, play.stats);
    stats.wealth = clampStat((stats.wealth || 0) + wealthDelta);
    const cashHoldings = Math.max(0, (play.cashHoldings || 0) + wealthDelta * cashUnit);
    const nextAssets = assets.filter((x) => x.id !== a.stockId);
    play = Object.assign({}, play, { stats, cashHoldings, assets: nextAssets });
    effects.push({ type: 'stockSell', stockId: a.stockId, at: clock });
    return { stats, cashHoldings, assets: nextAssets, profitWon, sellPrice, buyPrice: asset.buyPrice };
  }

  function sellAsset(kind, a) {
    requirePlay();
    record(Object.assign({ type: kind }, a));
    const assets = arr(play.assets);
    let target;
    let sellPrice;
    if (kind === 'sellProperty') {
      if (!a.propertyId || !String(a.propertyId).startsWith('investment-property-')) fail('invalid-argument', '판매할 투자 부동산을 선택해주세요.');
      target = assets.find((x) => x && x.id === a.propertyId && x.type === 'realestate');
      if (!target) fail('failed-precondition', '보유 중인 투자 부동산이 아닙니다.');
      sellPrice = Math.max(1, Math.round(Number(target.currentPrice) || Number(target.buyPrice) || 100000000));
    } else {
      if (!a.investmentId || !String(a.investmentId).startsWith('interest-investment-')) fail('invalid-argument', '해지할 투자 예금상품을 선택해주세요.');
      target = assets.find((x) => x && x.id === a.investmentId && x.type === 'movable' && String(x.id).startsWith('interest-investment-'));
      if (!target) fail('failed-precondition', '보유 중인 투자 예금상품이 아닙니다.');
      sellPrice = Math.max(1, Math.round(Number(target.principalWon) || 100000000));
    }
    const wealthDelta = Math.round(sellPrice / engine.cashUnitForAge(play.stageIndex));
    const stats = Object.assign({}, play.stats);
    stats.wealth = clampStat((stats.wealth || 0) + wealthDelta);
    const cashHoldings = Math.max(0, (play.cashHoldings || 0) + sellPrice);
    const nextAssets = assets.filter((x) => x.id !== target.id);
    play = Object.assign({}, play, { stats, cashHoldings, assets: nextAssets });
    return { stats, cashHoldings, assets: nextAssets, soldLabel: target.label, sellPrice };
  }

  function craft(a) {
    requirePlay();
    record(Object.assign({ type: 'craft' }, a));
    const product = GAME_DATA.DIY_CRAFT_PRODUCTS.find((p) => p.id === a.productId);
    if (!product) fail('invalid-argument', '존재하지 않는 제작품입니다.');
    const assets = arr(play.assets);
    if (!assets.some((x) => x.type === 'hardware-tool')) fail('failed-precondition', '제작에 필요한 연장이 없습니다.');
    const stageIndex = Number(play.stageIndex);
    const count = Number(play.diyCraftStageIndex) === stageIndex ? Math.max(0, Number(play.diyCraftCount) || 0) : 0;
    if (count >= MAX_DIY_CRAFTS_PER_TURN) fail('resource-exhausted', '한 턴에 가구는 최대 5개까지 만들 수 있습니다.', { reason: 'craft-limit' });
    const crafted = {
      id: 'diy-' + product.id + '-' + clock + '-' + Math.floor(rng() * 1e6),
      label: product.label, type: 'diy-craft', productId: product.id, sellWealthDelta: product.sellWealthDelta
    };
    const stats = Object.assign({}, play.stats);
    stats.happiness = clampStat((stats.happiness || 0) + (product.craftHappinessDelta || 0));
    play = Object.assign({}, play, { stats, assets: assets.concat([crafted]), diyCraftStageIndex: stageIndex, diyCraftCount: count + 1 });
    return { stats, assets: play.assets, crafted, result: product.craftResult, diyCraftCount: count + 1, diyCraftLimit: MAX_DIY_CRAFTS_PER_TURN };
  }

  function sellDiy(a) {
    requirePlay();
    record(Object.assign({ type: 'sellDiy' }, a));
    const assets = arr(play.assets);
    const asset = assets.find((x) => x.id === a.assetId && x.type === 'diy-craft');
    if (!asset) fail('invalid-argument', '보유하지 않은 제작품입니다.');
    const wealthDelta = asset.sellWealthDelta || 0;
    const stats = Object.assign({}, play.stats);
    stats.wealth = clampStat((stats.wealth || 0) + wealthDelta);
    const cashHoldings = Math.max(0, (play.cashHoldings || 0) + wealthDelta * engine.cashUnitForAge(play.stageIndex));
    const nextAssets = assets.filter((x) => x.id !== a.assetId);
    play = Object.assign({}, play, { stats, cashHoldings, assets: nextAssets });
    return { stats, cashHoldings, assets: nextAssets, soldLabel: asset.label };
  }

  // 도난 차량 신고(서버 reportStolenVehicle과 같은 판정). 판 안에서만 영향이 있다.
  async function reportVehicle(a) {
    requirePlay();
    record(Object.assign({ type: 'reportVehicle' }, a || {}));
    const assets = arr(play.assets);
    const idx = assets.findIndex((x) => x.type === 'vehicle' && x.stolen);
    if (idx === -1) fail('failed-precondition', '신고할 도난 차량이 없습니다.');
    const asset = assets[idx];
    const currentStageIndex = play.stageIndex || 0;
    if (asset.lastReportedStageIndex === currentStageIndex) {
      fail('failed-precondition', '올해는 이미 신고했습니다. 내년에 다시 시도해주세요.', { reason: 'already-reported-this-year' });
    }
    const rate = engine.worldStateRateOf(await engine.fetchWorldStateRates(), 'policeCorruption');
    const recoveryChance = VEHICLE_REPORT_RECOVERY_MAX - (VEHICLE_REPORT_RECOVERY_MAX - VEHICLE_REPORT_RECOVERY_MIN) * rate;
    const recovered = rng() < recoveryChance;
    const newAssets = assets.slice();
    if (recovered) {
      const restored = Object.assign({}, asset, { label: asset.originalLabel || asset.label });
      delete restored.stolen;
      delete restored.originalLabel;
      delete restored.lastReportedStageIndex;
      newAssets[idx] = restored;
      effects.push({ type: 'vehicleOwner', owns: true, at: clock });
    } else {
      newAssets[idx] = Object.assign({}, asset, { lastReportedStageIndex: currentStageIndex });
    }
    play = Object.assign({}, play, { assets: newAssets });
    return { ok: true, recovered };
  }

  // 다른 플레이어에게 차를 도난당함(서버가 lifeGame/vehicleTheftInbox/{uid}에 남긴 알림을
  // 판을 열 때 한 번 받아 적용). 보험이 있거나 차가 없으면 아무 일도 없다.
  async function vehicleStolen(a) {
    requirePlay();
    record(Object.assign({ type: 'vehicleStolen' }, a || {}));
    const assets = arr(play.assets);
    const idx = assets.findIndex((x) => x.type === 'vehicle' && !x.stolen);
    if (idx === -1 || assets.some((x) => x.type === 'insurance')) return { stolen: false };
    const vehicle = assets[idx];
    const newAssets = assets.slice();
    newAssets[idx] = Object.assign({}, vehicle, { stolen: true, originalLabel: vehicle.label, label: vehicle.label + '(절도 당함)', lastReportedStageIndex: -1 });
    play = Object.assign({}, play, { assets: newAssets });
    effects.push({ type: 'vehicleOwner', owns: false, at: clock });
    return { stolen: true, label: vehicle.label, assets: newAssets };
  }

  // 실패한 행동은 기록에서 빼야 재계산이 같아진다. 판 상태는 실패 전 그대로다.
  function guard(fn) {
    return async (a) => {
      const before = actions.length;
      const beforeFx = effects.length;
      const beforeClock = clock;
      const beforePlay = play;
      try {
        return await fn(a);
      } catch (e) {
        actions.length = before;
        effects.length = beforeFx;
        clock = beforeClock;
        play = beforePlay;
        throw e;
      }
    };
  }

  return {
    version: SESSION_VERSION,
    seed,
    world,
    engine,
    start: guard(start),
    importPlay: guard(importPlay),
    resumeView,
    choose: guard(choose),
    roll: guard(roll),
    sellStock: guard(sellStock),
    sellProperty: guard((a) => sellAsset('sellProperty', a)),
    sellInterest: guard((a) => sellAsset('sellInterest', a)),
    craft: guard(craft),
    sellDiy: guard(sellDiy),
    reportVehicle: guard(reportVehicle),
    vehicleStolen: guard(vehicleStolen),
    getPlay: () => play,
    getActions: () => actions.slice(),
    getEffects: () => effects.slice(),
    // 이어하기: 저장해 둔 seed·world·actions로 처음부터 다시 돌린다.
    snapshot: () => ({ version: SESSION_VERSION, seed, world, actions: actions.slice() })
  };
}

const HANDLERS = { start: 'start', import: 'importPlay', choose: 'choose', roll: 'roll', sellStock: 'sellStock', sellProperty: 'sellProperty', sellInterest: 'sellInterest', craft: 'craft', sellDiy: 'sellDiy', reportVehicle: 'reportVehicle', vehicleStolen: 'vehicleStolen' };

// 기록을 처음부터 다시 돌린다. 브라우저 이어하기와 서버 검증이 같이 쓴다.
// 모달만 여는 선택처럼 실패할 수 있는 행동은 기록에 남지 않으므로 실패하면 기록 위조다.
async function replaySession(snap) {
  if (!snap || snap.version !== SESSION_VERSION) fail('invalid-argument', '지원하지 않는 기록 형식입니다.');
  const s = createSession({ seed: snap.seed, world: snap.world });
  for (const action of arr(snap.actions)) {
    const name = HANDLERS[action && action.type];
    if (!name) fail('invalid-argument', '알 수 없는 행동입니다.');
    const args = Object.assign({}, action);
    delete args.type;
    await s[name](args);
  }
  return s;
}

module.exports = { createSession, replaySession, SESSION_VERSION, MAX_DIY_CRAFTS_PER_TURN };

export default module.exports;
