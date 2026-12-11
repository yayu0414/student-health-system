(() => {
  'use strict';

  const SESSION_KEY = 'studentHealth.session.v1';
  let currentUser = null;
  try { currentUser = JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { currentUser = null; }
  if (!currentUser || !currentUser.username) { window.location.replace('auth.html'); return; }
  const STORAGE_KEY = `studentHealthManager.v1.${currentUser.username}`;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const pageMeta = {
    dashboard: ['健康概览', '集中查看最新指标、趋势与本周健康行动。'],
    profile: ['健康档案', '维护个人基础信息、健康目标与病史记录。'],
    entry: ['数据录入', '录入新的健康指标，系统将自动校验并重新评估。'],
    trends: ['趋势分析', '查看单项指标随时间的变化，并结合参考区间判断。'],
    assessment: ['健康评估', '基于阈值分级与加权评分生成可解释结论。'],
    plan: ['计划打卡', '把评估结果拆解成每天可以完成的健康行动。'],
    report: ['周期报告', '汇总阶段数据、评估结论和计划执行情况。']
  };

  const metricMeta = {
    bmi: { label: 'BMI', unit: '', color: '#29a8c6', normalMin: 18.5, normalMax: 23.9, decimals: 1 },
    systolic: { label: '收缩压', unit: 'mmHg', color: '#ed5a54', normalMin: 90, normalMax: 119, decimals: 0 },
    diastolic: { label: '舒张压', unit: 'mmHg', color: '#f2a822', normalMin: 60, normalMax: 79, decimals: 0 },
    glucose: { label: '空腹血糖', unit: 'mmol/L', color: '#58b99d', normalMin: 3.9, normalMax: 6.1, decimals: 1 },
    heartRate: { label: '静息心率', unit: '次/分', color: '#017fbe', normalMin: 60, normalMax: 100, decimals: 0 },
    sleep: { label: '睡眠时长', unit: '小时', color: '#7769c9', normalMin: 7, normalMax: 9, decimals: 1 },
    exercise: { label: '运动时长', unit: '分钟', color: '#58b99d', normalMin: 30, normalMax: 60, decimals: 0 }
  };

  const localISO = (date = new Date()) => {
    const offset = date.getTimezoneOffset();
    return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10);
  };
  const shiftDate = (days) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return localISO(date);
  };
  const uid = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const round = (value, decimals = 1) => Number(Number(value).toFixed(decimals));
  const formatDate = (iso, withYear = true) => {
    if (!iso) return '--';
    const date = new Date(`${iso}T00:00:00`);
    return new Intl.DateTimeFormat('zh-CN', withYear
      ? { year: 'numeric', month: '2-digit', day: '2-digit' }
      : { month: '2-digit', day: '2-digit' }).format(date);
  };

  const defaultData = () => ({
    profile: {
      name: currentUser.displayName || currentUser.username,
      gender: '', age: '', height: '', weight: '', goal: '', allergies: '', history: '', familyHistory: '',
      updatedAt: localISO()
    },
    records: [],
    plans: [],
    planDate: localISO(),
    completedDates: []
  });

  const loadData = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultData();
      const parsed = JSON.parse(raw);
      if (!parsed.profile || !Array.isArray(parsed.records) || !Array.isArray(parsed.plans)) return defaultData();
      parsed.completedDates = Array.isArray(parsed.completedDates) ? parsed.completedDates : [];
      return parsed;
    } catch (error) {
      console.warn('读取当前账号数据失败，已初始化空白档案。', error);
      return defaultData();
    }
  };

  let state = loadData();
  let currentPage = 'dashboard';
  let dashboardMetric = 'bmi';
  let trendMetric = 'bmi';
  let trendRange = '7';
  let confirmAction = null;
  let toastTimer = null;

  const saveData = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  const sortedRecordsAsc = () => [...state.records].sort((a, b) => a.date.localeCompare(b.date));
  const latestRecord = () => sortedRecordsAsc().at(-1) || null;

  const bmiCategory = (bmi) => {
    if (bmi >= 18.5 && bmi < 24) return { state: '正常', tone: 'good' };
    if (bmi < 18.5) return { state: '偏低', tone: 'watch' };
    if (bmi < 28) return { state: '偏高', tone: 'watch' };
    return { state: '预警', tone: 'alert' };
  };

  const evaluateRecord = (record) => {
    if (!record) return null;
    const items = [];
    const bmiInfo = bmiCategory(record.bmi);
    const bmiScore = bmiInfo.tone === 'good' ? 100 : bmiInfo.tone === 'watch' ? 75 : 45;
    items.push({ key: 'bmi', label: 'BMI', value: record.bmi, unit: '', weight: 25, score: bmiScore, status: bmiInfo.tone === 'good' ? '正常' : bmiInfo.tone === 'watch' ? '关注' : '预警', reason: bmiInfo.tone === 'good' ? 'BMI 处于 18.5–23.9 的正常区间。' : bmiInfo.tone === 'watch' ? 'BMI 偏离正常区间，建议结合饮食与运动持续观察。' : 'BMI 已进入预警区间，建议进一步咨询专业人员。' });

    let bpScore = 40, bpStatus = '预警', bpReason = '血压处于较高区间，建议复测并咨询专业人员。';
    if (record.systolic < 120 && record.diastolic < 80) { bpScore = 100; bpStatus = '正常'; bpReason = '血压低于 120/80 mmHg，处于理想范围。'; }
    else if (record.systolic < 130 && record.diastolic < 85) { bpScore = 85; bpStatus = '正常高值'; bpReason = '血压接近正常上限，建议保持低盐饮食与规律运动。'; }
    else if (record.systolic < 140 && record.diastolic < 90) { bpScore = 65; bpStatus = '关注'; bpReason = '血压进入关注区间，建议连续测量并记录变化。'; }
    items.push({ key: 'bloodPressure', label: '血压', value: `${record.systolic}/${record.diastolic}`, unit: 'mmHg', weight: 25, score: bpScore, status: bpStatus, reason: bpReason });

    let glucoseScore = 40, glucoseStatus = '预警', glucoseReason = '空腹血糖偏高，建议复测并咨询专业人员。';
    if (record.glucose >= 3.9 && record.glucose <= 6.1) { glucoseScore = 100; glucoseStatus = '正常'; glucoseReason = '空腹血糖处于 3.9–6.1 mmol/L 的参考范围。'; }
    else if (record.glucose < 3.9) { glucoseScore = 55; glucoseStatus = '关注'; glucoseReason = '空腹血糖偏低，建议关注进食规律与测量条件。'; }
    else if (record.glucose <= 7.0) { glucoseScore = 70; glucoseStatus = '关注'; glucoseReason = '空腹血糖略高，建议复测并观察饮食变化。'; }
    items.push({ key: 'glucose', label: '空腹血糖', value: record.glucose, unit: 'mmol/L', weight: 20, score: glucoseScore, status: glucoseStatus, reason: glucoseReason });

    const heartGood = record.heartRate >= 60 && record.heartRate <= 100;
    const heartWatch = (record.heartRate >= 50 && record.heartRate < 60) || (record.heartRate > 100 && record.heartRate <= 110);
    items.push({ key: 'heartRate', label: '静息心率', value: record.heartRate, unit: '次/分', weight: 15, score: heartGood ? 100 : heartWatch ? 70 : 40, status: heartGood ? '正常' : heartWatch ? '关注' : '预警', reason: heartGood ? '静息心率处于 60–100 次/分的常见参考范围。' : heartWatch ? '静息心率接近边界，建议在安静状态下复测。' : '静息心率明显偏离常见范围，建议进一步关注。' });

    const sleepScore = record.sleep >= 7 && record.sleep <= 9 ? 100 : (record.sleep >= 6 && record.sleep < 7) || (record.sleep > 9 && record.sleep <= 10) ? 75 : 50;
    items.push({ key: 'sleep', label: '睡眠时长', value: record.sleep, unit: '小时', weight: 15, score: sleepScore, status: sleepScore === 100 ? '正常' : sleepScore === 75 ? '关注' : '预警', reason: sleepScore === 100 ? '睡眠时长处于 7–9 小时的推荐范围。' : sleepScore === 75 ? '睡眠时长略偏离推荐范围，建议保持固定作息。' : '睡眠时长明显不足或过长，建议优先调整作息。' });

    const score = Math.round(items.reduce((sum, item) => sum + item.score * item.weight / 100, 0));
    const grade = score >= 90 ? '优' : score >= 80 ? '良' : score >= 65 ? '关注' : '预警';
    const risk = score >= 90 ? '低风险' : score >= 80 ? '较低风险' : score >= 65 ? '需关注' : '预警';
    const summary = score >= 90 ? '整体健康状态良好，各项指标较稳定，继续保持当前节奏。' : score >= 80 ? '整体状态较稳定，个别指标仍有改善空间，建议持续记录。' : score >= 65 ? '存在需要关注的指标，建议结合趋势调整作息与生活方式。' : '多项指标已进入预警区间，建议尽快复测并咨询专业人员。';
    return { score, grade, risk, summary, items };
  };

  const showToast = (message) => {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2400);
  };

  const openConfirm = (title, text, action) => {
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text;
    confirmAction = action;
    $('#confirmModal').hidden = false;
    $('#acceptConfirmBtn').focus();
  };

  const closeConfirm = () => {
    $('#confirmModal').hidden = true;
    confirmAction = null;
  };

  const showPage = (page) => {
    if (!pageMeta[page]) return;
    currentPage = page;
    $$('.app-page').forEach((section) => {
      const active = section.id === `page-${page}`;
      section.hidden = !active;
      section.classList.toggle('is-active', active);
    });
    $$('.nav-item').forEach((button) => button.classList.toggle('is-active', button.dataset.page === page));
    $('#pageTitle').textContent = pageMeta[page][0];
    $('#pageSubtitle').textContent = pageMeta[page][1];
    $('#pageBreadcrumb').textContent = pageMeta[page][0];
    if (page === 'profile') fillProfileForm();
    if (page === 'trends') renderTrendPage();
    if (page === 'assessment') renderAssessment();
    if (page === 'plan') renderPlanPage();
    if (page === 'report') renderReport();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const buildChart = (container, records, metric, large = false) => {
    const meta = metricMeta[metric];
    if (!container) return;
    if (!records.length) { container.innerHTML = '<div class="empty-state">暂无健康记录。</div>'; return; }
    const width = 900;
    const height = large ? 340 : 270;
    const pad = { left: 48, right: 18, top: 24, bottom: 38 };
    const values = records.map((record) => Number(record[metric]));
    const normalMin = Number(meta.normalMin);
    const normalMax = Number(meta.normalMax);
    let minValue = Math.min(...values, normalMin);
    let maxValue = Math.max(...values, normalMax);
    const buffer = Math.max((maxValue - minValue) * 0.22, maxValue * 0.06, 0.5);
    minValue -= buffer;
    maxValue += buffer;
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const x = (index) => pad.left + (records.length === 1 ? plotW / 2 : (index / (records.length - 1)) * plotW);
    const y = (value) => pad.top + ((maxValue - value) / (maxValue - minValue)) * plotH;
    const normalY1 = y(Math.min(normalMax, maxValue));
    const normalY2 = y(Math.max(normalMin, minValue));
    const points = values.map((value, index) => [x(index), y(value)]);
    const path = points.map(([px, py], index) => `${index === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    const area = `${path} L${points.at(-1)[0].toFixed(1)},${(height - pad.bottom).toFixed(1)} L${points[0][0].toFixed(1)},${(height - pad.bottom).toFixed(1)} Z`;
    const grid = [0, 1, 2, 3].map((i) => {
      const gy = pad.top + plotH * i / 3;
      const value = maxValue - (maxValue - minValue) * i / 3;
      return `<line class="chart-grid-line" x1="${pad.left}" y1="${gy}" x2="${width - pad.right}" y2="${gy}"/><text class="chart-label" x="4" y="${gy + 3}">${value.toFixed(meta.decimals)}</text>`;
    }).join('');
    const labels = records.map((record, index) => {
      if (records.length > 7 && index % 2 === 1 && index !== records.length - 1) return '';
      return `<text class="chart-label" x="${x(index)}" y="${height - 12}" text-anchor="middle">${formatDate(record.date, false)}</text>`;
    }).join('');
    const dots = points.map(([px, py], index) => `<circle class="chart-point" cx="${px}" cy="${py}" r="${index === points.length - 1 ? 7 : 5}" fill="${meta.color}"/>`).join('');
    container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${meta.label}趋势图"><rect class="chart-normal-band" x="${pad.left}" y="${normalY1}" width="${plotW}" height="${Math.max(normalY2 - normalY1, 2)}"/><line x1="${pad.left}" y1="${normalY1}" x2="${width - pad.right}" y2="${normalY1}" stroke="#58b99d" stroke-width="1.5" stroke-dasharray="7 6"/><line x1="${pad.left}" y1="${normalY2}" x2="${width - pad.right}" y2="${normalY2}" stroke="#58b99d" stroke-width="1.5" stroke-dasharray="7 6"/>${grid}<path class="chart-area" d="${area}" fill="${meta.color}"/><path class="chart-line" d="${path}" stroke="${meta.color}"/>${dots}${labels}</svg>`;
  };

  const renderDashboard = () => {
    const latest = latestRecord();
    const evaluation = evaluateRecord(latest);
    const profile = state.profile;
    const hour = new Date().getHours();
    const greet = hour < 6 ? '凌晨好' : hour < 12 ? '上午好' : hour < 18 ? '下午好' : '晚上好';
    $('#dashboardGreeting').textContent = `${greet}，${profile.name}`;
    $('#sidebarName').textContent = profile.name;
    $('#sidebarAvatar').textContent = profile.name.slice(0, 1);
    if (!latest || !evaluation) {
      $('#dashboardScoreRing').style.setProperty('--score', 0);
      $('#dashboardScore').textContent = '--'; $('#dashboardGrade').textContent = '--';
      $('#dashboardScoreTitle').textContent = '等待第一条健康记录';
      $('#dashboardScoreText').textContent = '先完善健康档案并录入一条记录，系统会自动生成健康评估。';
      $('#dashboardSummary').textContent = '完成健康档案后，录入第一条健康记录开始你的健康追踪。';
      $('#latestRecordTag').textContent = '最近记录：暂无';
      $('#riskTag').textContent = '风险等级：待评估';
      ['metricBmi','metricBp','metricSleep','metricExercise'].forEach((id) => { $('#' + id).textContent = '--'; });
      ['metricBmiState','metricBpState','metricSleepState','metricExerciseState'].forEach((id) => { $('#' + id).textContent = '暂无数据'; });
      $('#dashboardPlanRing').style.setProperty('--progress', 0);
      $('#dashboardPlanRing span').textContent = '0%';
      $('#dashboardPlanCount').textContent = '0 / 0';
      $('#dashboardTasks').innerHTML = '<div class="empty-state">录入数据后可生成健康计划。</div>';
      $('#dashboardChart').innerHTML = '<div class="empty-state">录入健康记录后显示趋势图。</div>';
      $('#dashboardChartNote').textContent = '至少录入一条健康记录后开始分析。';
      $('#recentRecordsBody').innerHTML = '<tr><td colspan="8" class="empty-cell">暂无记录，请先新增健康指标。</td></tr>';
      return;
    }
    $('#dashboardScoreRing').style.setProperty('--score', evaluation.score);
    $('#dashboardScore').textContent = evaluation.score;
    $('#dashboardGrade').textContent = evaluation.grade;
    $('#dashboardScoreTitle').textContent = `${evaluation.risk} · ${evaluation.grade}`;
    $('#dashboardScoreText').textContent = evaluation.summary;
    $('#dashboardSummary').textContent = evaluation.summary;
    $('#latestRecordTag').textContent = `最近记录：${formatDate(latest.date)}`;
    $('#riskTag').textContent = `风险等级：${evaluation.risk}`;

    const bmiInfo = bmiCategory(latest.bmi);
    $('#metricBmi').textContent = latest.bmi.toFixed(1);
    $('#metricBmiState').textContent = bmiInfo.state;
    $('#metricBp').textContent = `${latest.systolic}/${latest.diastolic}`;
    $('#metricBpState').textContent = latest.systolic < 120 && latest.diastolic < 80 ? '理想范围' : '需要观察';
    $('#metricSleep').textContent = `${latest.sleep.toFixed(1)} h`;
    $('#metricSleepState').textContent = latest.sleep >= 7 && latest.sleep <= 9 ? '达到推荐' : '低于目标';
    $('#metricExercise').textContent = `${latest.exercise} min`;
    $('#metricExerciseState').textContent = latest.exercise >= 30 ? '达标' : '可继续增加';

    const planDone = state.plans.filter((plan) => plan.done).length;
    const planProgress = state.plans.length ? Math.round(planDone / state.plans.length * 100) : 0;
    $('#dashboardPlanRing').style.setProperty('--progress', planProgress);
    $('#dashboardPlanRing span').textContent = `${planProgress}%`;
    $('#dashboardPlanCount').textContent = `${planDone} / ${state.plans.length}`;
    $('#dashboardTasks').innerHTML = state.plans.slice(0, 4).map((plan) => `<div class="compact-task ${plan.done ? 'done' : ''}"><span>${plan.done ? '✓' : '○'}</span><strong>${plan.title}</strong><small>+${plan.points}</small></div>`).join('');

    const recent = sortedRecordsAsc().slice(-5).reverse();
    $('#recentRecordsBody').innerHTML = recent.map((record) => {
      const itemEval = evaluateRecord(record);
      return `<tr><td>${formatDate(record.date)}</td><td>${record.bmi.toFixed(1)}</td><td>${record.systolic}/${record.diastolic}</td><td>${record.glucose.toFixed(1)}</td><td>${record.heartRate}</td><td>${record.sleep.toFixed(1)} h</td><td>${record.exercise} min</td><td><span class="status-pill ${itemEval.grade === '关注' ? 'warn' : itemEval.grade === '预警' ? 'danger' : ''}">${itemEval.grade}</span></td></tr>`;
    }).join('') || '<tr><td colspan="8" class="empty-cell">暂无记录</td></tr>';

    const chartRecords = sortedRecordsAsc().slice(-8);
    buildChart($('#dashboardChart'), chartRecords, dashboardMetric);
    const first = chartRecords[0];
    const last = chartRecords.at(-1);
    const diff = Number(last[dashboardMetric]) - Number(first[dashboardMetric]);
    $('#dashboardChartNote').textContent = `${metricMeta[dashboardMetric].label} 较首条记录${diff >= 0 ? '上升' : '下降'} ${Math.abs(diff).toFixed(metricMeta[dashboardMetric].decimals)}${metricMeta[dashboardMetric].unit ? ` ${metricMeta[dashboardMetric].unit}` : ''}，绿色区域为参考范围。`;
  };

  const fillProfileForm = () => {
    const profile = state.profile;
    $('#profileName').value = profile.name || '';
    $('#profileGender').value = profile.gender || '女';
    $('#profileAge').value = profile.age || '';
    $('#profileHeight').value = profile.height || '';
    $('#profileWeight').value = profile.weight || '';
    $('#profileGoal').value = profile.goal || '';
    $('#profileAllergies').value = profile.allergies || '';
    $('#profileHistory').value = profile.history || '';
    $('#profileFamilyHistory').value = profile.familyHistory || '';
    renderProfilePreview();
  };

  const renderProfilePreview = () => {
    const profile = state.profile;
    const required = ['name', 'gender', 'age', 'height', 'weight', 'goal', 'allergies', 'history', 'familyHistory'];
    const complete = required.filter((key) => String(profile[key] ?? '').trim() !== '').length;
    const bmi = profile.height ? round(profile.weight / Math.pow(profile.height / 100, 2), 1) : null;
    $('#profileCompletion').textContent = `完善度 ${Math.round(complete / required.length * 100)}%`;
    $('#profileAvatar').textContent = (profile.name || '未').slice(0, 1);
    $('#profilePreviewName').textContent = profile.name || '未命名用户';
    $('#profilePreviewMeta').textContent = `${profile.age || '--'} 岁 · ${profile.gender || '--'}`;
    $('#profilePreviewGoal').textContent = profile.goal || '尚未设置';
    $('#profilePreviewBmi').textContent = bmi ?? '--';
    $('#profilePreviewRecords').textContent = state.records.length;
  };

  const renderEntryTables = () => {
    const rows = sortedRecordsAsc().slice().reverse();
    $('#recordCountBig').textContent = state.records.length;
    $('#allRecordsBody').innerHTML = rows.map((record) => {
      return `<tr><td>${formatDate(record.date)}</td><td>${record.bmi.toFixed(1)}</td><td>${record.systolic}/${record.diastolic}</td><td>${record.glucose.toFixed(1)}</td><td>${record.heartRate}</td><td>${record.sleep.toFixed(1)} h</td><td>${record.exercise} min</td><td><button class="row-delete" type="button" data-delete-record="${record.id}">删除</button></td></tr>`;
    }).join('') || '<tr><td colspan="8" class="empty-cell">暂无记录，请新增一条健康指标。</td></tr>';
  };

  const renderTrendPage = () => {
    const count = trendRange === 'all' ? 999 : Number(trendRange);
    const records = sortedRecordsAsc().slice(-count);
    buildChart($('#trendPageChart'), records, trendMetric, true);
    const values = records.map((record) => Number(record[trendMetric]));
    const meta = metricMeta[trendMetric];
    const latest = values.at(-1);
    const average = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    const first = values[0];
    const change = values.length > 1 ? latest - first : 0;
    const variability = values.length > 1 ? Math.sqrt(values.reduce((sum, value) => sum + Math.pow(value - average, 2), 0) / values.length) : 0;
    $('#trendSummaryGrid').innerHTML = [
      ['最新值', `${latest?.toFixed(meta.decimals) ?? '--'} ${meta.unit}`, meta.label],
      ['平均值', `${average ? average.toFixed(meta.decimals) : '--'} ${meta.unit}`, '所选范围内'],
      ['变化幅度', `${change >= 0 ? '+' : ''}${change.toFixed(meta.decimals)} ${meta.unit}`, `波动 ${variability.toFixed(meta.decimals)}`]
    ].map(([label, value, note]) => `<div class="trend-summary"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join('');
    const latestRecordValue = records.at(-1);
    const insights = [];
    if (latestRecordValue) {
      insights.push(`最新${meta.label}为 ${latestRecordValue[trendMetric].toFixed(meta.decimals)} ${meta.unit}，参考区间约为 ${meta.normalMin}–${meta.normalMax} ${meta.unit}。`);
      insights.push(`所选范围内共 ${records.length} 条记录，整体${change > 0 ? '呈上升趋势' : change < 0 ? '呈下降趋势' : '基本平稳'}，变化幅度为 ${Math.abs(change).toFixed(meta.decimals)} ${meta.unit}。`);
      insights.push(change === 0 ? '建议继续按相似条件记录，积累更多数据后再判断趋势。' : '单次波动不等于持续异常，建议结合生活方式、测量条件和后续记录综合判断。');
    } else insights.push('暂无足够记录生成趋势解读。');
    $('#trendInsights').innerHTML = insights.map((text, index) => `<div class="insight-item"><span>${index + 1}</span><p>${text}</p></div>`).join('');
  };

  const renderAssessment = () => {
    const latest = latestRecord();
    const evaluation = evaluateRecord(latest);
    if (!evaluation) {
      $('#assessmentScore').textContent = '--';
      $('#assessmentGrade').textContent = '--';
      $('#assessmentRisk').textContent = '等待数据';
      return;
    }
    $('#assessmentScoreRing').style.setProperty('--score', evaluation.score);
    $('#assessmentScore').textContent = evaluation.score;
    $('#assessmentGrade').textContent = evaluation.grade;
    $('#assessmentRisk').textContent = evaluation.risk;
    $('#assessmentSummary').textContent = evaluation.summary;
    const weights = [['BMI', 25, '#29a8c6'], ['血压', 25, '#ed5a54'], ['血糖', 20, '#58b99d'], ['心率', 15, '#f2a822'], ['睡眠', 15, '#7769c9']];
    $('#assessmentWeights').innerHTML = weights.map(([label, value, color]) => `<div class="weight-row"><span>${label}</span><i style="--w:${value}%;--c:${color}"></i><b>${value}%</b></div>`).join('');
    const rules = [
      ['BMI', '正常：18.5–23.9；24–27.9 关注；≥28 预警'],
      ['血压', '理想：<120/80；正常高值：<130/85；≥140/90 预警'],
      ['空腹血糖', '参考：3.9–6.1；6.1–7.0 关注；>7.0 预警'],
      ['静息心率', '参考：60–100 次/分；接近边界时复测'],
      ['睡眠时长', '推荐：7–9 小时；6–7 或 9–10 小时关注']
    ];
    $('#assessmentRules').innerHTML = rules.map(([name, text]) => `<div class="rule-item"><strong>${name}</strong><span>${text}</span></div>`).join('');
    $('#metricAssessmentList').innerHTML = evaluation.items.map((item) => {
      const tone = item.status === '正常' || item.status === '正常高值' ? 'good' : item.status === '关注' ? 'watch' : 'alert';
      return `<article class="metric-assessment"><header><h3>${item.label}</h3><span class="metric-state state-${tone}">${item.status}</span></header><strong>${typeof item.value === 'number' ? item.value.toFixed(item.key === 'bmi' || item.key === 'glucose' || item.key === 'sleep' ? 1 : 0) : item.value}</strong><p>${item.reason}</p></article>`;
    }).join('');
  };

  const generatePlanTasks = (evaluation) => {
    const record = latestRecord();
    const tasks = [];
    if (record.sleep < 7) tasks.push({ id: uid(), title: '23:30 前入睡', detail: '争取保证 7–9 小时睡眠', points: 10, done: false });
    tasks.push({ id: uid(), title: '快走或中等强度运动 30 分钟', detail: '可分两次完成', points: 10, done: false });
    if (record.bmi >= 24) tasks.push({ id: uid(), title: '减少高糖零食与含糖饮料', detail: '用水果或坚果替代', points: 10, done: false });
    else tasks.push({ id: uid(), title: '记录晚餐与饮水量', detail: '晚餐七分饱，饮水 1500–2000 ml', points: 5, done: false });
    if (record.systolic >= 130 || record.diastolic >= 85) tasks.push({ id: uid(), title: '每日早晚测量血压', detail: '在安静状态下测量并记录', points: 10, done: false });
    else tasks.push({ id: uid(), title: '完成 5 分钟拉伸', detail: '久坐后活动肩颈和腰背', points: 5, done: false });
    return tasks;
  };

  const renderPlanPage = () => {
    const done = state.plans.filter((task) => task.done).length;
    const total = state.plans.length;
    const progress = total ? Math.round(done / total * 100) : 0;
    $('#planPageRing').style.setProperty('--progress', progress);
    $('#planPageRing span').textContent = `${progress}%`;
    $('#planPageCount').textContent = `${done} / ${total}`;
    $('#planPageHint').textContent = progress === 100 ? '今日任务已全部完成，继续保持。' : '完成每日任务，让评估结果转化为行动。';
    $('#planTaskList').innerHTML = state.plans.map((task) => `<div class="plan-task ${task.done ? 'done' : ''}"><label class="task-check"><input type="checkbox" data-plan-id="${task.id}" ${task.done ? 'checked' : ''}></label><div class="task-copy"><strong>${task.title}</strong><small>${task.detail}</small></div><span class="task-points">+${task.points}</span></div>`).join('') || '<div class="empty-state">暂无计划任务，请根据评估结果生成计划。</div>';
    const evaluation = evaluateRecord(latestRecord());
    $('#todayAdvice').textContent = evaluation ? (evaluation.items.find((item) => item.status !== '正常')?.reason || '当前各项指标较稳定，保持规律作息与运动。') : '请先录入健康数据。';
    $('#planStreak').textContent = new Set(state.completedDates).size;
  };

  const renderReport = () => {
    const latest = latestRecord();
    const evaluation = evaluateRecord(latest);
    const records = sortedRecordsAsc().slice(-7);
    if (!latest || !evaluation) {
      $('#reportScore').textContent = '--';
      $('#reportGrade').textContent = '--';
      return;
    }
    const periodStart = records[0]?.date || latest.date;
    const periodEnd = latest.date;
    $('#reportPeriod').textContent = `周期：${formatDate(periodStart)} — ${formatDate(periodEnd)}`;
    $('#reportScore').textContent = evaluation.score;
    $('#reportGrade').textContent = evaluation.grade;
    $('#reportRisk').textContent = evaluation.risk;
    $('#reportSummary').textContent = evaluation.summary;
    $('#reportGeneratedDate').textContent = formatDate(localISO());
    const bmiChange = records.length > 1 ? latest.bmi - records[0].bmi : 0;
    const sleepChange = records.length > 1 ? latest.sleep - records[0].sleep : 0;
    const planDone = state.plans.filter((task) => task.done).length;
    const planProgress = state.plans.length ? Math.round(planDone / state.plans.length * 100) : 0;
    $('#reportMetrics').innerHTML = [
      ['BMI', latest.bmi.toFixed(1), bmiCategory(latest.bmi).state],
      ['血压', `${latest.systolic}/${latest.diastolic}`, latest.systolic < 120 && latest.diastolic < 80 ? '理想' : '观察'],
      ['空腹血糖', `${latest.glucose.toFixed(1)} mmol/L`, latest.glucose >= 3.9 && latest.glucose <= 6.1 ? '正常' : '关注'],
      ['睡眠', `${latest.sleep.toFixed(1)} 小时`, latest.sleep >= 7 && latest.sleep <= 9 ? '达标' : '需调整'],
      ['计划执行率', `${planProgress}%`, `${planDone}/${state.plans.length} 项`]
    ].map(([label, value, note]) => `<div><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join('');
    $('#reportTrendText').textContent = `近 ${records.length} 次记录中，BMI ${bmiChange === 0 ? '基本持平' : bmiChange > 0 ? `上升 ${bmiChange.toFixed(1)}` : `下降 ${Math.abs(bmiChange).toFixed(1)}`}；睡眠时长${sleepChange === 0 ? '保持稳定' : sleepChange > 0 ? `增加 ${sleepChange.toFixed(1)} 小时` : `减少 ${Math.abs(sleepChange).toFixed(1)} 小时`}。`;
    $('#reportPlanText').textContent = `本周计划共 ${state.plans.length} 项，已完成 ${planDone} 项，执行率为 ${planProgress}%。${planProgress >= 80 ? '执行情况良好，建议继续保持。' : '仍有提升空间，可从最容易完成的任务开始。'}`;
    const advice = evaluation.items.filter((item) => item.status !== '正常').map((item) => item.reason);
    $('#reportAdviceText').textContent = advice.length ? advice.slice(0, 3).join('\n') : '当前各项指标较稳定，建议保持规律作息、均衡饮食与每周运动习惯，并继续按周记录。';
  };

  const downloadFile = (filename, content, type = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const recordsToCSV = () => {
    const header = ['日期', '体重kg', 'BMI', '收缩压', '舒张压', '空腹血糖', '静息心率', '睡眠小时', '运动分钟', '备注'];
    const lines = sortedRecordsAsc().map((record) => [record.date, record.weight, record.bmi, record.systolic, record.diastolic, record.glucose, record.heartRate, record.sleep, record.exercise, record.note || ''].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','));
    return [header.join(','), ...lines].join('\n');
  };

  const buildReportText = () => {
    const latest = latestRecord();
    const evaluation = evaluateRecord(latest);
    if (!latest || !evaluation) return '暂无健康数据。';
    return [
      '学生健康管理系统｜个人健康报告',
      `生成日期：${formatDate(localISO())}`,
      `最近记录：${formatDate(latest.date)}`,
      `综合评分：${evaluation.score}（${evaluation.grade}，${evaluation.risk}）`,
      `评估摘要：${evaluation.summary}`,
      '',
      `BMI：${latest.bmi.toFixed(1)}`,
      `血压：${latest.systolic}/${latest.diastolic} mmHg`,
      `空腹血糖：${latest.glucose.toFixed(1)} mmol/L`,
      `静息心率：${latest.heartRate} 次/分`,
      `睡眠：${latest.sleep.toFixed(1)} 小时`,
      `运动：${latest.exercise} 分钟`,
      '',
      '单项结论：',
      ...evaluation.items.map((item) => `- ${item.label}：${item.status}。${item.reason}`),
      '',
      '说明：本报告仅供个人健康管理参考，不构成医疗诊断。'
    ].join('\n');
  };

  const renderAll = () => {
    renderDashboard();
    renderProfilePreview();
    renderEntryTables();
    renderTrendPage();
    renderAssessment();
    renderPlanPage();
    renderReport();
    if (currentPage === 'profile') fillProfileForm();
  };

  const updateToday = () => {
    const now = new Date();
    $('#todayDate').textContent = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(now);
    $('#todayWeekday').textContent = new Intl.DateTimeFormat('zh-CN', { weekday: 'long' }).format(now);
    if (!$('#recordDate').value) $('#recordDate').value = localISO(now);
  };

  const updateBmiPreview = () => {
    const weight = Number($('#recordWeight').value);
    const height = Number(state.profile.height);
    if (!weight || !height) {
      $('#bmiPreview').textContent = '--';
      $('#bmiPreviewState').textContent = '填写体重后自动计算';
      return;
    }
    const bmi = round(weight / Math.pow(height / 100, 2), 1);
    $('#bmiPreview').textContent = bmi.toFixed(1);
    $('#bmiPreviewState').textContent = `${bmiCategory(bmi).state} · 身高 ${height} cm`;
  };

  $$('.nav-item').forEach((button) => button.addEventListener('click', () => showPage(button.dataset.page)));
  $$('[data-go-page]').forEach((button) => button.addEventListener('click', () => showPage(button.dataset.goPage)));
  $('#quickAddBtn').addEventListener('click', () => {
    showPage('entry');
    window.setTimeout(() => $('#recordWeight').focus(), 150);
  });

  $$('#dashboardMetricSwitch button').forEach((button) => {
    button.addEventListener('click', () => {
      dashboardMetric = button.dataset.metric;
      $$('#dashboardMetricSwitch button').forEach((item) => item.classList.toggle('is-active', item === button));
      renderDashboard();
    });
  });

  $('#trendMetricSelect').addEventListener('change', (event) => { trendMetric = event.target.value; renderTrendPage(); });
  $('#trendRangeSelect').addEventListener('change', (event) => { trendRange = event.target.value; renderTrendPage(); });

  $('#profileForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.profile = {
      ...state.profile,
      name: String(form.get('name')).trim(), gender: form.get('gender'), age: Number(form.get('age')),
      height: Number(form.get('height')), weight: Number(form.get('weight')), goal: String(form.get('goal')).trim(),
      allergies: String(form.get('allergies')).trim(), history: String(form.get('history')).trim(),
      familyHistory: String(form.get('familyHistory')).trim(), updatedAt: localISO()
    };
    saveData();
    renderAll();
    fillProfileForm();
    showToast('健康档案已保存');
  });

  $('#profileForm').addEventListener('reset', () => window.setTimeout(fillProfileForm, 0));
  $('#recordWeight').addEventListener('input', updateBmiPreview);

  $('#recordForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const value = (id) => Number($(id).value);
    const weight = value('#recordWeight');
    const systolic = value('#recordSystolic');
    const diastolic = value('#recordDiastolic');
    const glucose = value('#recordGlucose');
    const heartRate = value('#recordHeartRate');
    const sleep = value('#recordSleep');
    const exercise = value('#recordExercise');
    const date = $('#recordDate').value;
    if (!date || [weight, systolic, diastolic, glucose, heartRate, sleep, exercise].some((number) => !Number.isFinite(number))) {
      showToast('请完整填写健康指标');
      return;
    }
    if (weight < 20 || weight > 200 || systolic < 60 || systolic > 250 || diastolic < 40 || diastolic > 160 || glucose < 1 || glucose > 30 || heartRate < 30 || heartRate > 220 || sleep < 0 || sleep > 16 || exercise < 0 || exercise > 300) {
      showToast('存在超出合理范围的数值，请检查单位和输入内容');
      return;
    }
    if (!state.profile.height) {
      showToast('请先在健康档案中填写身高');
      showPage('profile');
      return;
    }
    const bmi = round(weight / Math.pow(state.profile.height / 100, 2), 1);
    state.records.push({ id: uid(), date, weight, bmi, systolic, diastolic, glucose, heartRate, sleep, exercise, note: $('#recordNote').value.trim() });
    state.profile.weight = weight;
    saveData();
    $('#recordForm').reset();
    $('#recordDate').value = localISO();
    updateBmiPreview();
    renderAll();
    showToast('健康记录已保存，并已重新生成评估');
    showPage('dashboard');
  });

  $('#fillDemoRecordBtn').addEventListener('click', () => {
    const latest = latestRecord() || { weight: state.profile.weight, systolic: 118, diastolic: 76, glucose: 5.0, heartRate: 74, sleep: 7.2, exercise: 30 };
    $('#recordDate').value = localISO();
    $('#recordWeight').value = (latest.weight + 0.1).toFixed(1);
    $('#recordSystolic').value = latest.systolic;
    $('#recordDiastolic').value = latest.diastolic;
    $('#recordGlucose').value = latest.glucose.toFixed(1);
    $('#recordHeartRate').value = latest.heartRate;
    $('#recordSleep').value = latest.sleep.toFixed(1);
    $('#recordExercise').value = latest.exercise;
    $('#recordNote').value = '示例记录：状态平稳';
    updateBmiPreview();
  });

  $('#allRecordsBody').addEventListener('click', (event) => {
    const button = event.target.closest('[data-delete-record]');
    if (!button) return;
    const record = state.records.find((item) => item.id === button.dataset.deleteRecord);
    if (!record) return;
    openConfirm('删除健康记录', `确定删除 ${formatDate(record.date)} 的记录吗？删除后将重新计算健康评估。`, () => {
      state.records = state.records.filter((item) => item.id !== record.id);
      saveData();
      renderAll();
      showToast('健康记录已删除');
    });
  });

  $('#exportRecordsBtn').addEventListener('click', () => {
    downloadFile(`健康记录_${localISO()}.csv`, `\uFEFF${recordsToCSV()}`, 'text/csv;charset=utf-8');
    showToast('健康记录 CSV 已导出');
  });

  $('#generatePlanBtn').addEventListener('click', () => {
    const evaluation = evaluateRecord(latestRecord());
    if (!evaluation) {
      showToast('请先录入健康记录');
      showPage('entry');
      return;
    }
    state.plans = generatePlanTasks(evaluation);
    state.planDate = localISO();
    saveData();
    renderAll();
    renderPlanPage();
    showToast('已根据最新评估生成本周计划');
  });

  $('#planTaskList').addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-plan-id]');
    if (!checkbox) return;
    const task = state.plans.find((item) => item.id === checkbox.dataset.planId);
    if (!task) return;
    task.done = checkbox.checked;
    const today = localISO();
    const allDone = state.plans.length > 0 && state.plans.every((item) => item.done);
    if (allDone && !state.completedDates.includes(today)) state.completedDates.push(today);
    if (!allDone) state.completedDates = state.completedDates.filter((date) => date !== today);
    saveData();
    renderDashboard();
    renderPlanPage();
    renderReport();
    showToast(task.done ? '任务已完成，继续保持' : '任务已恢复为待完成');
  });

  $('#resetDemoBtn').addEventListener('click', () => {
    openConfirm('清空并重置数据', '当前账号的健康档案与全部记录将被清空，且无法恢复。确定继续吗？', () => {
      state = defaultData();
      saveData();
      renderAll();
      fillProfileForm();
      showPage('dashboard');
      showToast('当前账号数据已重置');
    });
  });

  $('#logoutBtn').addEventListener('click', () => {
    openConfirm('退出登录', '退出后当前账号数据仍会保存在浏览器中，下次登录可继续使用。', () => {
      localStorage.removeItem(SESSION_KEY);
      window.location.replace('auth.html');
    });
  });

  $('#printReportBtn').addEventListener('click', () => window.print());

  $('#downloadReportBtn').addEventListener('click', () => {
    downloadFile(`健康报告_${localISO()}.txt`, buildReportText());
    showToast('文本报告已下载');
  });

  $('#downloadAllBtn').addEventListener('click', () => {
    downloadFile(`健康数据_${localISO()}.json`, JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
    showToast('全部健康数据已下载');
  });

  $('#acceptConfirmBtn').addEventListener('click', () => {
    const action = confirmAction;
    closeConfirm();
    if (typeof action === 'function') action();
  });
  $('#cancelConfirmBtn').addEventListener('click', closeConfirm);
  $('#confirmModal').addEventListener('click', (event) => {
    if (event.target === $('#confirmModal')) closeConfirm();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('#confirmModal').hidden) closeConfirm();
  });

  updateToday();
  fillProfileForm();
  renderAll();
  updateBmiPreview();
})();

