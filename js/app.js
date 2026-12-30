/* ============================================
   琬钰老师的辅导员工作台 - 主应用逻辑
   ============================================ */

// ========== 全局状态 ==========
const state = {
  currentModule: 'dashboard',
  students: [],
  filteredStudents: [],
  selectedStudentIds: new Set(),
  grades: [],
  assessments: [],
  currentPage: 1,
  pageSize: 20,
  filterConditions: {},
  charts: {},
  editingStudentId: null,
  fileImportCallback: null,
  studentFields: [],      // 学生字段配置（动态）
  studentListColumns: []  // 学生总览表显示列（动态）
};

// ========== 动态字段系统配置 ==========

// 核心固定字段（不能删除/重命名，但可以显示/隐藏）
const CORE_FIELDS = ['studentId', 'name'];

// 系统内部字段（完全不显示在页面上）
const SYSTEM_FIELDS = ['id', 'createdAt', 'updatedAt'];

// 常用字段中文映射（遇到这些列名自动识别）
const FIELD_NAME_MAP = {
  'studentId': '学号',
  'name': '姓名',
  'gender': '性别',
  'sex': '性别',
  'ethnicity': '民族',
  'nation': '民族',
  'birthDate': '出生日期',
  'birthday': '出生日期',
  'gradeLevel': '学历层次',
  'education': '学历层次',
  'year': '年级',
  'grade': '年级',
  'major': '专业',
  'majorName': '专业',
  'className': '班级',
  'class': '班级',
  'administrativeClass': '班级',
  'phone': '联系方式',
  'mobile': '联系方式',
  'contact': '联系方式',
  'address': '家庭住址',
  'homeAddress': '家庭住址',
  'careerGoal': '生涯规划目标',
  'career': '生涯规划目标',
  'plan': '生涯规划目标',
  'politicalStatus': '政治面貌',
  'party': '政治面貌',
  'idCard': '身份证号',
  'idNumber': '身份证号',
  'email': '电子邮箱',
  'qq': 'QQ号',
  'wechat': '微信号',
  'dormitory': '宿舍号',
  'room': '宿舍号',
  'nativePlace': '籍贯',
  'origin': '籍贯',
  'enrollmentDate': '入学日期',
  'graduationDate': '预计毕业日期',
  'highSchool': '毕业中学',
  'parentName': '家长姓名',
  'parentPhone': '家长联系方式',
  'fatherName': '父亲姓名',
  'fatherPhone': '父亲联系方式',
  'motherName': '母亲姓名',
  'motherPhone': '母亲联系方式',
  'emergencyContact': '紧急联系人',
  'emergencyPhone': '紧急联系电话',
  'studentStatus': '学籍状态',
  'status': '学籍状态',
  '备注': '备注',
  'note': '备注',
  'notes': '备注'
};

// 默认总览表显示列（新增父母联系方式默认显示）
const DEFAULT_LIST_COLUMNS = ['studentId', 'name', 'gender', 'year', 'major', 'className', 'ethnicity', 'gradeLevel', 'careerGoal', 'phone', 'fatherPhone', 'motherPhone'];

// 字段分组（用于详情页展示）
const FIELD_GROUPS = {
  '基本信息': ['studentId', 'name', 'gender', 'ethnicity', 'birthDate', 'politicalStatus', 'idCard'],
  '学籍信息': ['gradeLevel', 'year', 'major', 'className', 'studentStatus', 'enrollmentDate', 'graduationDate'],
  '联系方式': ['phone', 'email', 'qq', 'wechat', 'address', 'dormitory'],
  '家庭信息': ['parentName', 'parentPhone', 'fatherName', 'fatherPhone', 'motherName', 'motherPhone', 'emergencyContact', 'emergencyPhone', 'nativePlace', 'highSchool'],
  '生涯发展': ['careerGoal'],
  '其他信息': []
};

// 字段类型推断
function detectFieldType(key, values) {
  if (['gender', 'sex', 'ethnicity', 'nation', 'politicalStatus', 'gradeLevel', 'careerGoal', 'studentStatus'].includes(key)) return 'select';
  if (['birthDate', 'enrollmentDate', 'graduationDate'].includes(key)) return 'date';
  const nonEmpty = values.filter(v => v !== '' && v != null);
  if (nonEmpty.length === 0) return 'text';
  const allNumbers = nonEmpty.every(v => !isNaN(parseFloat(v)) && isFinite(v));
  if (allNumbers) return 'number';
  return 'text';
}

// 标准化学号（去除空白、不可见字符，并修复数值 .0 / 科学计数法）
function normalizeStudentId(id) {
  if (id == null || id === '') return '';
  let s = String(id).replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, '').trim();
  // Excel 常把长学号读成 "2023123456.0" 或科学计数法，统一转纯数字字符串
  if (/^-?\d+\.0+$/.test(s)) s = s.split('.')[0];
  if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(s)) {
    const n = Number(s);
    if (!isNaN(n) && isFinite(n)) s = String(Math.round(n));
  }
  return s;
}

// 让出主线程，防止大数据量循环阻塞 UI
function yieldToMain() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

// 清理列名（去除所有空白和不可见字符）
function cleanColumnName(name) {
  return String(name ?? '')
    .replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, '')
    .replace(/^[^\u4e00-\u9fa5a-zA-Z0-9_]+/g, '')
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9_]+$/g, '')
    .trim();
}

// 自动检测表头行：返回第一个看起来像表头的行号（0-based）
function findHeaderIndex(rows) {
  const idKeys = ['学号', '考号', '考生号', '学籍号'];
  const nameKeys = ['姓名', '学生姓名', '名字'];
  const scoreKeys = ['学分加权平均分', '加权总分', '加权平均成绩', '加权平均分', '学业加权总分', '总分', '成绩', '分数'];
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const cleaned = row.map(c => cleanColumnName(String(c || ''))).filter(Boolean);
    const hasId = cleaned.some(c => idKeys.some(k => c.includes(k)));
    const hasName = cleaned.some(c => nameKeys.some(k => c.includes(k)));
    const hasScore = cleaned.some(c => scoreKeys.some(k => c.includes(k)));
    // 至少要找到学号/姓名之一，并且要有成绩相关列（或学号列）才认为是表头
    if ((hasId || hasName) && (hasId || hasScore)) return i;
  }
  return 0;
}

// 从列名推断字段key
function columnToFieldKey(columnName) {
  const lower = cleanColumnName(columnName);
  if (!lower) return 'custom_unknown';

  // 1. 先检查精确规则匹配（最具体，如"父亲联系方式"优先于"联系方式"）
  const rules = [
    [/^(学号|考号|编号|学籍号)$/, 'studentId'],
    [/学号|学籍|考号|考生号|编号/i, 'studentId'],
    [/^(姓名|学生姓名|名字)$/, 'name'],
    [/^(性别|男女)$/, 'gender'],
    [/^(民族|族别)$/, 'ethnicity'],
    [/^(出生日期|生日|出生年月)$/, 'birthDate'],
    [/^(学历层次|学历|培养层次|层次)$/, 'gradeLevel'],
    [/^(年级|入学年份|届)$/, 'year'],
    [/^(专业|专业名称)$/, 'major'],
    [/^(班级|行政班|教学班)$/, 'className'],
    [/^(手机|电话|联系方式|手机号|联系电话|本人电话|本人联系方式|本人手机)$/, 'phone'],
    [/^(家庭住址|住址|地址|家庭地址|现住址)$/, 'address'],
    [/^(生涯规划|生涯目标|规划目标|职业规划|毕业意向|生涯规划信息|生涯规划目标)$/, 'careerGoal'],
    [/^(政治面貌|党派)$/, 'politicalStatus'],
    [/^(身份证号|身份证|证件号)$/, 'idCard'],
    [/^(邮箱|电子邮箱|邮件)$/, 'email'],
    [/^(QQ)$/, 'qq'],
    [/^(微信|微信号)$/, 'wechat'],
    [/^(宿舍|寝室|房间号)$/, 'dormitory'],
    [/^(籍贯|生源地)$/, 'nativePlace'],
    [/^(入学日期|入学时间)$/, 'enrollmentDate'],
    [/^(预计毕业|毕业日期|离校时间)$/, 'graduationDate'],
    [/^(毕业中学|高中)$/, 'highSchool'],
    [/^(父亲联系方式|父亲电话|父亲手机|父亲手机号|父亲联系电话|爸爸联系方式|爸爸电话|爸爸手机)$/, 'fatherPhone'],
    [/^(母亲联系方式|母亲电话|母亲手机|母亲手机号|母亲联系电话|妈妈联系方式|妈妈电话|妈妈手机)$/, 'motherPhone'],
    [/^(父亲姓名|父亲名字|爸爸姓名)$/, 'fatherName'],
    [/^(母亲姓名|母亲名字|妈妈姓名)$/, 'motherName'],
    [/^(家长姓名|监护人姓名)$/, 'parentName'],
    [/^(家长电话|家长联系方式|家长手机|监护人电话)$/, 'parentPhone'],
    [/^(紧急联系人|紧急联系人姓名)$/, 'emergencyContact'],
    [/^(紧急联系电话|紧急电话)$/, 'emergencyPhone'],
    [/^(学籍状态|在读状态|状态)$/, 'studentStatus'],
    [/^(备注|说明|备注信息)$/, 'notes']
  ];
  for (const [regex, key] of rules) {
    if (regex.test(lower)) return key;
  }

  // 2. 再检查 FIELD_NAME_MAP 精确匹配
  for (const [key, names] of Object.entries(FIELD_NAME_MAP)) {
    if (typeof names === 'string' && lower === names) return key;
  }

  // 3. 最后检查 FIELD_NAME_MAP 模糊匹配（includes）
  for (const [key, names] of Object.entries(FIELD_NAME_MAP)) {
    if (typeof names === 'string' && names.length >= 3 && lower.includes(names)) return key;
  }

  // 4. 未知列名：使用安全的自定义 key
  const safeKey = lower.replace(/[^\u4e00-\u9fa5a-zA-Z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').substring(0, 50);
  return safeKey ? 'custom_' + safeKey : 'custom_unknown';
}

// 获取字段显示名
function getFieldDisplayName(key) {
  if (FIELD_NAME_MAP[key]) return FIELD_NAME_MAP[key];
  if (key.startsWith('custom_')) return key.replace('custom_', '');
  return key;
}

// 加载字段配置
async function loadStudentFieldConfig() {
  const savedFields = await getSetting('studentFields');
  const savedColumns = await getSetting('studentListColumns');
  const configVersion = await getSetting('fieldConfigVersion');

  // V4 迁移：清除旧的字段配置，重新识别所有字段并自动显示父母联系方式等字段
  if (!configVersion || configVersion < 4) {
    state.studentFields = [];
    state.studentListColumns = [];
    await setSetting('fieldConfigVersion', 4);
    await saveStudentFieldConfig();
  } else {
    state.studentFields = savedFields || [];
    state.studentListColumns = savedColumns || [];
  }
}

// 保存字段配置
async function saveStudentFieldConfig() {
  await setSetting('studentFields', state.studentFields);
  await setSetting('studentListColumns', state.studentListColumns);
}

// 同步字段配置（从所有学生数据中提取）
async function syncStudentFields(students) {
  const existingMap = {};
  state.studentFields.forEach(f => { existingMap[f.key] = f; });

  // 收集每个字段的所有值
  const fieldValues = {};
  students.forEach(s => {
    Object.keys(s).forEach(key => {
      if (SYSTEM_FIELDS.includes(key)) return;
      if (!fieldValues[key]) fieldValues[key] = [];
      fieldValues[key].push(s[key]);
    });
  });

  const newFields = [];

  // 先确保核心字段存在
  CORE_FIELDS.forEach(key => {
    const existing = existingMap[key];
    newFields.push({
      key,
      name: existing?.name || getFieldDisplayName(key),
      system: true,
      core: true,
      type: 'text',
      filterable: existing?.filterable !== undefined ? existing.filterable : true,
      showInList: existing?.showInList !== undefined ? existing.showInList : true
    });
  });

  // 其他字段
  Object.keys(fieldValues).forEach(key => {
    if (CORE_FIELDS.includes(key)) return;
    const existing = existingMap[key];
    const values = fieldValues[key];
    newFields.push({
      key,
      name: existing?.name || getFieldDisplayName(key),
      system: false,
      core: false,
      type: existing?.type || detectFieldType(key, values),
      filterable: existing?.filterable !== undefined ? existing.filterable : true,
      showInList: existing?.showInList !== undefined ? existing.showInList : state.studentListColumns.includes(key)
    });
  });

  // 按默认列顺序 + 其他字段字母顺序排序
  const orderMap = {};
  DEFAULT_LIST_COLUMNS.forEach((k, i) => orderMap[k] = i);
  newFields.sort((a, b) => {
    const oa = orderMap[a.key] !== undefined ? orderMap[a.key] : 1000;
    const ob = orderMap[b.key] !== undefined ? orderMap[b.key] : 1000;
    // 核心字段始终排在最前面
    if (a.core && !b.core) return -1;
    if (b.core && !a.core) return 1;
    if (oa !== ob) return oa - ob;
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  state.studentFields = newFields;

  // 同步列表列：核心字段始终显示
  if (!state.studentListColumns.includes('studentId')) state.studentListColumns.unshift('studentId');
  if (!state.studentListColumns.includes('name')) {
    const idx = state.studentListColumns.indexOf('studentId');
    state.studentListColumns.splice(idx + 1, 0, 'name');
  }

  // 新发现的字段（之前不在 existingMap 中的）自动加入列表显示
  newFields.forEach(f => {
    if (!state.studentListColumns.includes(f.key) && !existingMap[f.key]) {
      state.studentListColumns.push(f.key);
    }
  });

  // 父母联系方式类字段强制默认显示（如果数据中存在）
  const familyContactFields = ['fatherPhone', 'motherPhone', 'parentPhone', 'fatherName', 'motherName'];
  familyContactFields.forEach(key => {
    if (fieldValues[key] && !state.studentListColumns.includes(key)) {
      state.studentListColumns.push(key);
    }
  });

  // 清理不存在的列（学生数据中已没有该字段）
  state.studentListColumns = state.studentListColumns.filter(col => newFields.find(f => f.key === col));

  await saveStudentFieldConfig();
}

// ========== 导航配置 ==========
const NAV_ITEMS = [
  { id: 'dashboard', name: '工作台首页', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="7" height="7" rx="1" stroke="currentColor" stroke-width="2"/><rect x="14" y="3" width="7" height="7" rx="1" stroke="currentColor" stroke-width="2"/><rect x="3" y="14" width="7" height="7" rx="1" stroke="currentColor" stroke-width="2"/><rect x="14" y="14" width="7" height="7" rx="1" stroke="currentColor" stroke-width="2"/></svg>' },
  { id: 'students', name: '学生管理', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="9" cy="7" r="4" stroke="currentColor" stroke-width="2"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' },
  { id: 'grades', name: '学业成绩', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M22 10v6M2 10l10-5 10 5-10 5z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 12v5c3 3 9 3 12 0v-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { id: 'assessment', name: '综测管理', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M9 11l3 3L22 4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { id: 'awards', name: '获奖情况', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="6" stroke="currentColor" stroke-width="2"/><path d="M8.21 13.89L7 23l5-3 5 3-1.21-9.12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { id: 'career', name: '生涯规划', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 2L2 7l10 5 10-5-10-5z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M2 17l10 5 10-5M2 12l10 5 10-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { id: 'competitions', name: '竞赛指导', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M6 9H4.5a2.5 2.5 0 010-5H6M18 9h1.5a2.5 2.5 0 000-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0012 0V2z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  { id: 'calendar', name: '校历课表', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" stroke-width="2"/><line x1="16" y1="2" x2="16" y2="6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="8" y1="2" x2="8" y2="6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="3" y1="10" x2="21" y2="10" stroke="currentColor" stroke-width="2"/></svg>' },
  { id: 'news', name: '资讯推送', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M4 22h16a2 2 0 002-2V4l-10 5L2 4v16a2 2 0 002 2z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' },
  { id: 'project', name: '精品项目策划台', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M19 3v3M17.5 4.5h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' },
  { id: 'settings', name: '系统设置', icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' }
];

const MODULE_TITLES = {
  dashboard: '工作台首页',
  students: '学生综合数据管理',
  grades: '学业成绩及排名',
  assessment: '综合素质测评管理',
  awards: '学生获奖情况',
  career: '生涯规划大数据',
  competitions: '辅导员竞赛指导',
  calendar: '校历课表与提醒',
  news: '资讯推送',
  project: '个人精品项目策划台 · 辅导员说',
  settings: '系统设置'
};

// ========== 初始化 ==========
async function init() {
  await initDB();
  await loadStudentFieldConfig();
  initSupabase();
  // 立即后台预热 Supabase：用户填写登录信息期间项目已被唤醒，缩短点击登录后的等待
  if (isSupabaseReady()) warmupSupabase();

  if (isSupabaseReady()) {
    // Supabase 模式：检查已保存的登录会话
    let user = null;
    try {
      user = await getCurrentUser();
    } catch (e) {
      console.warn('读取本地登录会话失败:', e);
    }
    if (user) {
      // 已登录，立即进入页面，云端同步放到后台执行，避免云端慢时卡在加载界面
      showApp();
      smartSync().then(syncResult => {
        if (syncResult === 'pulled' || syncResult === 'synced') showToast('已从云端恢复数据', 'success');
        else if (syncResult === 'pushed') showToast('本地数据已上传云端', 'success');
        else if (syncResult === 'error') {
          showToast('云端同步失败，10秒后自动重试', 'info');
          setTimeout(() => retryBackgroundSync(2), 10000);
        }
      }).catch(e => {
        console.warn('云端同步失败，本次以本地数据运行:', e);
        showToast('云端暂时无法连接，10秒后自动重试', 'info');
        setTimeout(() => retryBackgroundSync(2), 10000);
      });
    } else {
      // 未登录，显示登录界面
      document.getElementById('loginScreen').style.display = 'flex';
      document.getElementById('setupScreen').style.display = 'none';
    }
  } else {
    // 纯本地模式（Supabase 未配置）
    const password = await getSetting('password');
    if (!password) {
      document.getElementById('setupScreen').style.display = 'flex';
      document.getElementById('loginScreen').style.display = 'none';
    } else {
      document.getElementById('loginScreen').style.display = 'flex';
      document.getElementById('setupScreen').style.display = 'none';
    }
  }
  bindAuthEvents();
  showTopbarDate();
}

function bindAuthEvents() {
  // 登录
  document.getElementById('loginBtn').addEventListener('click', handleLogin);
  document.getElementById('loginPassword').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleLogin();
  });
  // 注册
  const signUpBtn = document.getElementById('signUpBtn');
  if (signUpBtn) signUpBtn.addEventListener('click', handleSignUp);
  // 离线模式（云端故障时的应急入口，数据仅保存在本设备浏览器）
  const offlineBtn = document.getElementById('offlineBtn');
  if (offlineBtn) offlineBtn.addEventListener('click', handleOfflineMode);
  // 首次设置密码（本地模式）
  document.getElementById('setupBtn').addEventListener('click', handleSetup);
  // 退出
  document.getElementById('logoutBtn').addEventListener('click', handleLogout);
}

async function handleLogin() {
  const password = document.getElementById('loginPassword').value;
  const errorEl = document.getElementById('loginError');

  if (isSupabaseReady()) {
    const email = (document.getElementById('loginEmail') || {}).value?.trim() || '';
    if (!email) { errorEl.textContent = '请输入邮箱'; return; }
    if (!password) { errorEl.textContent = '请输入密码'; return; }

    const btn = document.getElementById('loginBtn');
    btn.disabled = true;
    errorEl.textContent = '';
    // 阶段提示：先显示"正在连接"，3秒后仍未完成则提示"云端唤醒中"，避免用户干等以为卡死
    let step = 0;
    btn.textContent = '⏳ 正在连接云端…';
    const hintTimer = setInterval(() => {
      step++;
      if (step === 1) btn.textContent = '⏳ 云端唤醒中，请稍候…';
      else if (step === 2) btn.textContent = '⏳ 仍在连接，可稍后或试离线模式';
    }, 3000);

    try {
      await supabaseSignIn(email, password);
      clearInterval(hintTimer);
      // 登录成功，立即进入页面，云端同步放到后台执行，避免云端慢时卡在登录界面
      showApp();
      showToast('登录成功，正在后台同步数据…', 'success');
      // 后台同步（不阻塞页面进入）
      smartSync().then(syncResult => {
        if (syncResult === 'pulled') showToast('已从云端恢复数据', 'success');
        else if (syncResult === 'pushed') showToast('本地数据已上传云端', 'success');
        else if (syncResult === 'synced') showToast('数据已同步', 'success');
        else if (syncResult === 'error') {
          showToast('云端同步失败，10秒后自动重试（本机数据可用）', 'info');
          setTimeout(() => retryBackgroundSync(2), 10000);
        }
      }).catch(syncErr => {
        console.warn('后台同步失败，使用本地数据:', syncErr);
        showToast('已进入页面，云端同步稍后自动重试（本机数据可用）', 'info');
        setTimeout(() => retryBackgroundSync(2), 10000);
      });
      return;
    } catch (e) {
      clearInterval(hintTimer);
      const msg = String(e.message || '');
      if (/load failed|fetch failed|failed to fetch|network|networkerror|timeout|aborted|超时/i.test(msg)) {
        errorEl.textContent = '云端服务暂时无法连接：免费版 Supabase 项目可能因一段时间未使用被暂停（冷启动较慢）。可先点击下方「离线模式进入」使用本设备数据，稍后登录 supabase.com 在项目页点击 Restore project 恢复。';
      } else {
        errorEl.textContent = msg || '登录失败，请检查邮箱和密码';
      }
    } finally {
      clearInterval(hintTimer);
      btn.textContent = '登 录';
      btn.disabled = false;
    }
  } else {
    // 纯本地模式
    if (!password) { errorEl.textContent = '请输入密码'; return; }
    const storedHash = await getSetting('password');
    if (simpleHash(password) === storedHash) {
      showApp();
    } else {
      errorEl.textContent = '密码错误，请重新输入';
      document.getElementById('loginPassword').value = '';
    }
  }
}

// 注册新账号（Supabase 模式）
async function handleSignUp() {
  const emailEl = document.getElementById('loginEmail');
  const email = emailEl ? emailEl.value.trim() : '';
  const password = document.getElementById('loginPassword').value;
  const errorEl = document.getElementById('loginError');

  if (!email) { errorEl.textContent = '请输入邮箱'; return; }
  if (password.length < 6) { errorEl.textContent = '密码至少6位'; return; }

  const btn = document.getElementById('signUpBtn');
  btn.textContent = '注册中...';
  btn.disabled = true;
  errorEl.textContent = '';

  try {
    await supabaseSignUp(email, password);
    showApp();
    showToast('注册成功，欢迎使用工作台', 'success');
  } catch (e) {
    const msg = String(e.message || '');
    if (/load failed|fetch failed|failed to fetch|network|networkerror|timeout|aborted/i.test(msg)) {
      errorEl.textContent = '云端服务暂时无法连接（项目可能被暂停），请稍后再试或使用「离线模式进入」';
    } else {
      errorEl.textContent = msg || '注册失败';
    }
  } finally {
    btn.textContent = '注册新账号';
    btn.disabled = false;
  }
}

// 离线模式：云端故障时的应急入口
// 数据只保存在当前设备的浏览器（IndexedDB）中，不联网，符合隐私保护要求
async function handleOfflineMode() {
  const storedHash = await getSetting('password');
  if (!storedHash) {
    const pw = prompt('首次使用离线模式，请设置一个本地访问密码（至少6位，仅用于本设备打开时验证）：');
    if (pw == null) return;
    if (pw.trim().length < 6) { alert('密码至少6位，请重试'); return; }
    await setSetting('password', simpleHash(pw.trim()));
  } else {
    const pw = prompt('请输入本地访问密码：');
    if (pw == null) return;
    if (simpleHash(pw) !== storedHash) { alert('密码错误'); return; }
  }
  // 关闭云同步，进入纯本地模式
  syncState.enabled = false;
  syncState.userEmail = null;
  showToast('已进入离线模式：数据仅保存在本设备浏览器。云端恢复后刷新页面即可重新邮箱登录同步', 'info');
  showApp();
}

async function handleSetup() {
  const pw = document.getElementById('setupPassword').value;
  const pw2 = document.getElementById('setupPasswordConfirm').value;
  const errorEl = document.getElementById('setupError');
  if (pw.length < 6) { errorEl.textContent = '密码至少6位'; return; }
  if (pw !== pw2) { errorEl.textContent = '两次密码不一致'; return; }
  await setSetting('password', simpleHash(pw));
  showToast('密码设置成功，欢迎进入工作台', 'success');
  showApp();
}

async function handleLogout() {
  if (!confirm('确定要退出登录吗？')) return;
  if (isSupabaseReady()) {
    try { await supabaseSignOut(); } catch (e) { console.warn('退出失败:', e); }
  }
  document.getElementById('mainApp').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'flex';
  const emailEl = document.getElementById('loginEmail');
  if (emailEl) emailEl.value = '';
  document.getElementById('loginPassword').value = '';
  document.getElementById('loginError').textContent = '';
}

// 后台自动重试同步
async function retryBackgroundSync(retries) {
  if (!isSupabaseReady() || !syncState.userEmail) return;
  try {
    const result = await smartSync(retries);
    if (result === 'pulled') showToast('重试成功：已从云端恢复数据', 'success');
    else if (result === 'pushed') showToast('重试成功：本地数据已上传云端', 'success');
    else if (result === 'synced') showToast('重试成功：数据已同步', 'success');
  } catch (e) {
    console.warn('后台重试同步仍失败:', e);
    showToast('云端仍无法连接，数据仅在本地可用', 'info');
  }
}

function showApp() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('setupScreen').style.display = 'none';
  document.getElementById('mainApp').style.display = 'flex';
  // 更新侧边栏用户显示
  if (syncState.userEmail) {
    const nameEl = document.getElementById('sidebarUserName');
    if (nameEl) nameEl.textContent = syncState.userEmail.split('@')[0];
  }
  updateSyncIndicator();
  initNavigation();
  navigateTo('dashboard');
}

function showTopbarDate() {
  const now = new Date();
  const days = ['日','一','二','三','四','五','六'];
  const dateStr = `${now.getFullYear()}年${now.getMonth()+1}月${now.getDate()}日 星期${days[now.getDay()]}`;
  const el = document.getElementById('topbarDate');
  if (el) el.textContent = dateStr;
  setTimeout(showTopbarDate, 60000);
}

// ========== 导航 ==========
function initNavigation() {
  const nav = document.getElementById('sidebarNav');
  nav.innerHTML = NAV_ITEMS.map(item =>
    `<div class="nav-item" data-module="${item.id}">${item.icon}<span>${item.name}</span></div>`
  ).join('');

  nav.querySelectorAll('.nav-item').forEach(el => {
    el.addEventListener('click', () => {
      navigateTo(el.dataset.module);
      if (window.innerWidth <= 768) closeSidebar();
    });
  });

  document.getElementById('mobileMenuBtn').addEventListener('click', toggleSidebar);
  document.getElementById('sidebarOverlay').addEventListener('click', closeSidebar);
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarOverlay').style.display =
    document.getElementById('sidebar').classList.contains('open') ? 'block' : 'none';
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').style.display = 'none';
}

function navigateTo(module) {
  state.currentModule = module;
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.module === module);
  });
  document.getElementById('topbarTitle').textContent = MODULE_TITLES[module] || '';
  const content = document.getElementById('mainContent');
  content.innerHTML = '';
  const renderer = MODULE_RENDERERS[module];
  if (renderer) renderer(content);
}

// ========== 工具函数 ==========
function showToast(msg, type = '') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = 'toast show ' + type;
  setTimeout(() => toast.classList.remove('show'), 3000);
}

function showModal(title, bodyHTML, footerHTML = '') {
  const container = document.getElementById('modalContainer');
  container.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <span class="modal-title">${title}</span>
        <button class="modal-close" onclick="closeModal()">&times;</button>
      </div>
      <div class="modal-body">${bodyHTML}</div>
      ${footerHTML ? `<div class="modal-footer">${footerHTML}</div>` : ''}
    </div>`;
  container.classList.add('show');
  container.addEventListener('click', (e) => {
    if (e.target === container) closeModal();
  });
}

function closeModal() {
  const container = document.getElementById('modalContainer');
  container.classList.remove('show');
  container.innerHTML = '';
  if (typeof _pendingPromptResolve !== 'undefined' && _pendingPromptResolve) {
    const resolve = _pendingPromptResolve;
    _pendingPromptResolve = null;
    resolve(null);
  }
  if (typeof _pendingAssessResolve !== 'undefined' && _pendingAssessResolve) {
    const resolve = _pendingAssessResolve;
    _pendingAssessResolve = null;
    resolve(null);
  }
}

// 自定义输入弹窗（替代被浏览器拦截的 prompt）
let _pendingPromptResolve = null;
function showPromptModal(title, label, placeholder, defaultValue) {
  return new Promise((resolve) => {
    _pendingPromptResolve = resolve;
    showModal(title, `
      <div class="input-group" style="margin-bottom:16px">
        <label class="input-label">${label}</label>
        <input type="text" class="input" id="f_promptInput" value="${defaultValue || ''}" placeholder="${placeholder || ''}" style="width:100%" onkeydown="if(event.key==='Enter'){confirmPromptModal()}">
      </div>
    `, `<button class="btn btn-outline" onclick="cancelPromptModal()">取消</button><button class="btn btn-primary" onclick="confirmPromptModal()">确定</button>`);
    setTimeout(() => { const el = document.getElementById('f_promptInput'); if (el) { el.focus(); el.select(); } }, 100);
  });
}
function confirmPromptModal() {
  const val = document.getElementById('f_promptInput')?.value.trim() || '';
  if (_pendingPromptResolve) { const r = _pendingPromptResolve; _pendingPromptResolve = null; r(val); }
  closeModal();
}
function cancelPromptModal() {
  if (_pendingPromptResolve) { const r = _pendingPromptResolve; _pendingPromptResolve = null; r(null); }
  closeModal();
}

// 综测导入：选择「年级 + 专业 + 学年」弹窗（年级/专业可下拉可选可手输，学年可手输）
let _pendingAssessResolve = null;
let _assessImportMeta = null;
function showAssessmentImportMeta(students, defaultMajor) {
  return new Promise((resolve) => {
    _pendingAssessResolve = resolve;
    // 专业候选：从学生库已有专业去重
    const majors = [...new Set((students || []).map(s => String(s.major || '').trim()).filter(Boolean))].sort();
    if (defaultMajor && !majors.includes(defaultMajor)) majors.unshift(defaultMajor);
    // 年级候选：从学生库 year 字段（如 2025级）去重
    const grades = [...new Set((students || []).map(s => String(s.year || '').trim()).filter(Boolean))].sort().reverse();
    // 学年候选：从学生年级 + 最近年份推断
    const nowY = new Date().getFullYear();
    const yearOpts = [];
    for (let y = nowY + 1; y >= nowY - 6; y--) yearOpts.push(`${y}-${y + 1}`);
    showModal('综测导入设置', `
      <div style="font-size:13px;color:var(--text-muted);margin-bottom:16px">请确认本次表格对应的<strong>年级、专业与学年</strong>，导入后系统按此归档。</div>
      <div class="input-group" style="margin-bottom:12px">
        <label class="input-label">年级 <span style="color:var(--text-muted);font-weight:400">（可下拉选择，也可直接输入）</span></label>
        <input type="text" class="input" id="f_assessGrade" list="assessGradeOpts" value="" placeholder="如：2025级" style="width:100%" onkeydown="if(event.key==='Enter'){document.getElementById('f_assessMajor').focus()}">
        <datalist id="assessGradeOpts">${grades.map(g => `<option value="${g}"></option>`).join('')}</datalist>
      </div>
      <div class="input-group" style="margin-bottom:12px">
        <label class="input-label">所属专业 <span style="color:var(--text-muted);font-weight:400">（可下拉选择，也可直接输入）</span></label>
        <input type="text" class="input" id="f_assessMajor" list="assessMajorOpts" value="${defaultMajor || ''}" placeholder="如：行政管理" style="width:100%" onkeydown="if(event.key==='Enter'){document.getElementById('f_assessYear').focus()}">
        <datalist id="assessMajorOpts">${majors.map(m => `<option value="${m}"></option>`).join('')}</datalist>
      </div>
      <div class="input-group">
        <label class="input-label">学年</label>
        <input type="text" class="input" id="f_assessYear" list="assessYearOpts" value="${yearOpts[1] || ''}" placeholder="如：2025-2026" style="width:100%" onkeydown="if(event.key==='Enter'){confirmAssessImportMeta()}">
        <datalist id="assessYearOpts">${yearOpts.map(y => `<option value="${y}"></option>`).join('')}</datalist>
      </div>
    `, `<button class="btn btn-outline" onclick="cancelAssessImportMeta()">取消</button><button class="btn btn-primary" onclick="confirmAssessImportMeta()">确定并导入</button>`);
    setTimeout(() => { const el = document.getElementById('f_assessGrade'); if (el) { el.focus(); } }, 100);
  });
}
function confirmAssessImportMeta() {
  const grade = document.getElementById('f_assessGrade')?.value.trim() || '';
  const major = document.getElementById('f_assessMajor')?.value.trim() || '';
  const year = document.getElementById('f_assessYear')?.value.trim() || '';
  if (!year) { showToast('请填写学年', 'error'); return; }
  if (_pendingAssessResolve) { const r = _pendingAssessResolve; _pendingAssessResolve = null; r({ grade, major, year }); }
  closeModal();
}
function cancelAssessImportMeta() {
  if (_pendingAssessResolve) { const r = _pendingAssessResolve; _pendingAssessResolve = null; r(null); }
  closeModal();
}

function desensitizeName(name) {
  if (!name || name.length <= 1) return name;
  if (name.length === 2) return name[0] + '*';
  return name[0] + '*'.repeat(name.length - 2) + name[name.length - 1];
}

function desensitizePhone(phone) {
  if (!phone || phone.length < 7) return phone;
  return phone.substring(0, 3) + '****' + phone.substring(phone.length - 4);
}

function desensitizeAddr(addr) {
  if (!addr) return addr;
  if (addr.length <= 6) return addr.substring(0, 2) + '**';
  return addr.substring(0, 4) + '****' + addr.substring(addr.length - 2);
}

function exportToExcel(data, filename, sheetName = 'Sheet1') {
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, filename);
}

function formatDate(date) {
  if (!date) return '';
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function showLoading(text = '加载中...') {
  const div = document.createElement('div');
  div.id = 'loadingOverlay';
  div.className = 'loading-overlay';
  div.innerHTML = `<div style="text-align:center"><div class="loading-spinner"></div><div class="loading-text">${text}</div></div>`;
  document.body.appendChild(div);
}

function hideLoading() {
  const el = document.getElementById('loadingOverlay');
  if (el) el.remove();
}

// ========== 模块渲染器 ==========
const MODULE_RENDERERS = {};

// ---------- 首页 ----------
MODULE_RENDERERS.dashboard = async function(container) {
  // 获取校历课表数据
  const scheduleImage = await getSetting('calendarImage');
  const schedule = await getSetting('schedule', []);

  const today = new Date();
  const currentDayIndex = (today.getDay() + 6) % 7;
  const days = ['周一','周二','周三','周四','周五','周六','周日'];
  const timeSlots = [
    { period: '第1-2节', time: '08:00-09:35' }, { period: '第3-4节', time: '09:50-11:25' },
    { period: '第5-6节', time: '11:40-13:15' }, { period: '第7-8节', time: '14:00-15:35' },
    { period: '第9-10节', time: '15:50-17:25' }, { period: '第11-12节', time: '19:00-20:35' }
  ];

  // 智能计算教学周
  const wi = await getWeekInfo();

  // 下一个法定假日
  const holidays = [
    { name: '国庆节', date: '10-01' },
    { name: '元旦', date: '01-01' },
    { name: '春节', date: '01-29' },
    { name: '清明节', date: '04-05' },
    { name: '劳动节', date: '05-01' },
    { name: '端午节', date: '06-19' },
    { name: '中秋节', date: '09-25' }
  ];
  let nextHoliday = null;
  let minDiff = Infinity;
  holidays.forEach(h => {
    const [m, d] = h.date.split('-').map(Number);
    let hDate = new Date(today.getFullYear(), m - 1, d);
    if (hDate < today) hDate.setFullYear(today.getFullYear() + 1);
    const diff = Math.ceil((hDate - today) / (1000 * 60 * 60 * 24));
    if (diff < minDiff) { minDiff = diff; nextHoliday = { ...h, daysLeft: diff }; }
  });

  // 整理本周课程（按天分组，按单双周过滤）
  const weekClasses = [];
  for (let di = 0; di < 7; di++) {
    const dayClasses = schedule.filter(s => s.day === di && isCourseThisWeek(s, wi)).sort((a, b) => a.slot - b.slot);
    if (dayClasses.length > 0) {
      weekClasses.push({
        dayIndex: di,
        dayName: days[di],
        isToday: di === currentDayIndex,
        classes: dayClasses.map(c => ({
          ...c,
          time: timeSlots[c.slot] ? timeSlots[c.slot].time : ''
        }))
      });
    }
  }
  const todayClasses = weekClasses.find(w => w.isToday);

  // 重点资讯：从 news-feed.json 读取最新 5 条（失败则回退到官网入口）
  let keyNews = [];
  try {
    const resp = await fetch('news-feed.json', { cache: 'default' });
    if (resp.ok) {
      const feed = await resp.json();
      keyNews = (feed.items || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 5);
    }
  } catch (e) { console.warn('[Dashboard] 资讯加载失败', e); }
  if (keyNews.length === 0) {
    keyNews = NEWS_SOURCES.slice(0, 5).map(s => ({ title: s.title, url: s.url, source: s.source, category: s.category, date: '' }));
  }

  container.innerHTML = `
    <div class="reminder-banner" id="reminderBanner" style="display:none">
      <span class="reminder-icon">⏰</span>
      <span id="reminderText"></span>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-bottom:16px">
      <!-- 校历卡片 -->
      <div class="card" style="margin-bottom:0">
        <div class="card-header">
          <div>
            <div class="card-title">📅 校历与教学周</div>
            <div class="card-subtitle">${wi ? wi.label : '尚未设置学期开始日期'}</div>
          </div>
          <button class="btn btn-outline btn-sm" onclick="navigateTo('calendar')">管理</button>
        </div>
        <div style="display:flex;gap:12px;align-items:flex-start">
          ${scheduleImage
            ? `<div style="width:80px;height:80px;border-radius:8px;overflow:hidden;flex-shrink:0;background:var(--bg-light)"><img src="${scheduleImage}" style="width:100%;height:100%;object-fit:cover" alt="校历"></div>`
            : `<div style="width:80px;height:80px;border-radius:8px;flex-shrink:0;background:var(--bg-light);display:flex;align-items:center;justify-content:center;font-size:28px">📅</div>`
          }
          <div style="flex:1;min-width:0">
            <div style="font-size:14px;color:var(--text-title);font-weight:600;margin-bottom:6px">
              ${nextHoliday ? `距${nextHoliday.name}还有 <span style="color:var(--primary);font-size:18px">${nextHoliday.daysLeft}</span> 天` : '假期信息加载中'}
            </div>
            <div style="font-size:13px;color:var(--text-muted);line-height:1.6">
              ${scheduleImage ? '校历已导入，点击管理查看完整校历' : '未导入校历图片，请至「校历课表」模块上传'}
            </div>
          </div>
        </div>
      </div>

      <!-- 本周课程卡片 -->
      <div class="card" style="margin-bottom:0">
        <div class="card-header">
          <div>
            <div class="card-title">📚 本周课程情况</div>
            <div class="card-subtitle">${wi ? `本周${wi.weekType}，已智能过滤课程 · ` : ''}${todayClasses ? `今天（${days[currentDayIndex]}）有 ${todayClasses.classes.length} 节课` : `今天（${days[currentDayIndex]}）无课`}</div>
          </div>
          <button class="btn btn-outline btn-sm" onclick="navigateTo('calendar')">课表</button>
        </div>
        ${weekClasses.length > 0
          ? `<div style="max-height:200px;overflow-y:auto;padding-right:4px">
              ${weekClasses.map(w => `
                <div style="margin-bottom:10px;padding:10px;border-radius:6px;background:${w.isToday ? 'var(--bg-blue)' : 'var(--bg-light)'};border-left:3px solid ${w.isToday ? 'var(--primary)' : 'transparent'}">
                  <div style="font-size:13px;font-weight:600;color:var(--text-title);margin-bottom:4px">${w.dayName}${w.isToday ? ' <span style="color:var(--primary);font-size:12px">（今天）</span>' : ''}</div>
                  <div style="display:flex;flex-wrap:wrap;gap:6px">
                    ${w.classes.map(c => `<span style="font-size:12px;color:var(--text-body);background:#fff;padding:3px 8px;border-radius:4px;border:1px solid var(--border-color)">${c.time} ${c.course}${c.location ? ' @' + c.location : ''}${c.weekType && c.weekType !== 'all' ? ` <span class="week-badge ${c.weekType}" style="font-size:8px">${c.weekType === 'odd' ? '单' : '双'}</span>` : ''}</span>`).join('')}
                  </div>
                </div>
              `).join('')}
             </div>`
          : `<div class="empty-state" style="padding:20px"><div class="empty-icon" style="font-size:32px">📚</div><div class="empty-text" style="font-size:13px">尚未录入课表，点击「课表」按钮添加</div></div>`
        }
      </div>
    </div>

    <!-- 重点资讯卡片 -->
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">📰 重点资讯</div>
          <div class="card-subtitle">官方渠道每日精选 · 点击打开原文</div>
        </div>
        <button class="btn btn-outline btn-sm" onclick="navigateTo('news')">查看更多</button>
      </div>
      <div>
        ${keyNews.map(s => `
          <div class="news-item">
            <span class="news-tag tag-blue">${escapeHtml(newsCatLabel(s.category) || s.source)}</span>
            <div class="news-content">
              <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">
                <div class="news-title">${escapeHtml(s.title)}</div>
              </a>
              <div class="news-meta">${escapeHtml(s.source || '')}${s.date ? ' · ' + escapeHtml(s.date) : ''} · 点击打开原文</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">快捷操作</div>
          <div class="card-subtitle">常用功能入口</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px">
        <button class="btn btn-outline" onclick="navigateTo('students')">📥 导入学生数据</button>
        <button class="btn btn-outline" onclick="navigateTo('grades')">📊 导入成绩</button>
        <button class="btn btn-outline" onclick="navigateTo('assessment')">📋 导入综测</button>
        <button class="btn btn-outline" onclick="navigateTo('competitions')">🏆 竞赛指导</button>
        <button class="btn btn-outline" onclick="navigateTo('calendar')">📅 校历课表</button>
        <button class="btn btn-outline" onclick="navigateTo('news')">📰 资讯推送</button>
      </div>
    </div>
  `;

  // 打卡提醒
  checkClockReminder();
};

function checkClockReminder() {
  const now = new Date();
  const hour = now.getHours();
  const minute = now.getMinutes();
  const day = now.getDay();

  if (day >= 1 && day <= 5 && hour === 8 && minute >= 35 && minute < 50) {
    const banner = document.getElementById('reminderBanner');
    const text = document.getElementById('reminderText');
    if (banner && text) {
      banner.style.display = 'flex';
      text.textContent = '提醒：请前往打卡机完成考勤打卡（8:40）';
    }
  }
  setTimeout(checkClockReminder, 30000);
}

// ---------- 学生管理 ----------
MODULE_RENDERERS.students = async function(container) {
  state.students = await dbGetAll('students');
  // 自动同步字段配置（兼容旧数据）
  await syncStudentFields(state.students);
  renderStudentList(container);
};

function renderStudentList(container) {
  const students = state.students;
  const columns = state.studentListColumns.filter(c => !SYSTEM_FIELDS.includes(c));

  // 顶部固定筛选器：搜索 + 学历层次 + 年级 + 专业 + 班级 + 性别 + 民族 + 政治面貌
  const topFilterFields = ['gradeLevel', 'year', 'major', 'className', 'gender', 'ethnicity', 'politicalStatus'];
  const topFiltersHtml = topFilterFields.map(key => {
    const field = state.studentFields.find(f => f.key === key);
    if (!field) return '';
    const values = [...new Set(students.map(s => s[key]).filter(Boolean))].sort();
    if (values.length === 0) return '';
    return `
      <select class="select student-filter" data-field="${key}" onchange="applyStudentFilter()">
        <option value="">全部${field.name}</option>
        ${values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('')}
      </select>
    `;
  }).join('');

  container.innerHTML = `
    ${renderStudentStats(students)}
    <div class="card">
      <div class="card-header" style="justify-content:flex-start;align-items:flex-start;gap:24px">
        <div style="display:flex;gap:8px;flex-wrap:wrap;flex-shrink:0">
          <button class="btn btn-primary" onclick="triggerStudentImport()">📥 导入Excel</button>
          <button class="btn btn-outline" onclick="showAddStudentForm()">➕ 手动添加</button>
          <button class="btn btn-outline" onclick="showFieldManager()">⚙️ 调整字段</button>
          <button class="btn btn-outline" onclick="exportStudentsList()">📤 导出全部</button>
          <button class="btn btn-outline" onclick="exportSelectedStudents()" id="exportSelectedBtn" style="display:none">📤 导出选中</button>
          <button class="btn btn-outline" onclick="editSelectedStudent()" id="editSelectedBtn">✏️ 编辑</button>
          <button class="btn btn-danger" onclick="deleteSelectedStudents()" id="deleteSelectedBtn">🗑️ 删除</button>
          <button class="btn btn-outline" onclick="fixStudentData()" title="合并重复学号/姓名的数据">🔧 修复重复</button>
        </div>
        <div>
          <div class="card-title">学生数据管理</div>
          <div class="card-subtitle">共 ${students.length} 名学生 · 已识别 ${state.studentFields.length} 个信息分类 · 支持Excel批量导入</div>
        </div>
      </div>

      <div class="filter-bar" id="studentFilterBar">
        <input type="text" class="input" id="searchInput" placeholder="搜索姓名/学号" style="min-width:160px" oninput="applyStudentFilter()">
        ${topFiltersHtml}
      </div>
      <div id="filterResultBar" class="filter-result-bar">共 ${students.length} 名学生</div>

      <div id="studentPaginationTop" class="pagination pagination-left pagination-top"></div>

      <div class="table-wrapper">
        <table class="data-table" id="studentTable">
          <thead>
            <tr>
              <th style="width:36px"><input type="checkbox" id="selectAllCheckbox" onchange="toggleSelectAll(this)"></th>
              <th style="width:48px">序号</th>
              ${columns.map(c => `<th>${getFieldDisplayName(c)}</th>`).join('')}
            </tr>
          </thead>
          <tbody id="studentTableBody"></tbody>
        </table>
      </div>
      <div id="studentPaginationBottom" class="pagination pagination-left"></div>
      <datalist id="careerGoalSuggestions">
        ${[...new Set(['暂未规划', '考研', '考公', '就业求职', '出国留学', ...students.map(s => String(s.careerGoal || '').trim()).filter(Boolean)])].map(v => `<option value="${escapeHtml(v)}"></option>`).join('')}
      </datalist>
    </div>
  `;

  applyStudentFilter();
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applyStudentFilter() {
  const search = (document.getElementById('searchInput')?.value || '').toLowerCase();

  // 收集顶部固定筛选条件
  const filterConditions = {};
  document.querySelectorAll('.student-filter').forEach(sel => {
    const field = sel.dataset.field;
    const value = sel.value;
    if (value) filterConditions[field] = value;
  });

  state.filteredStudents = state.students.filter(s => {
    if (search && !(s.name?.toLowerCase().includes(search) || s.studentId?.includes(search))) return false;
    for (const [field, value] of Object.entries(filterConditions)) {
      if (String(s[field] || '') !== value) return false;
    }
    return true;
  });

  state.currentPage = 1;
  renderStudentTable(state.filteredStudents);

  // 更新筛选结果计数
  const bar = document.getElementById('filterResultBar');
  if (bar) {
    bar.textContent = `当前筛选条件下共 ${state.filteredStudents.length} 名学生`;
  }
}

function renderStudentTable(students) {
  const tbody = document.getElementById('studentTableBody');
  if (!tbody) return;

  const columns = state.studentListColumns.filter(c => !SYSTEM_FIELDS.includes(c));
  const start = (state.currentPage - 1) * state.pageSize;
  const pageData = students.slice(start, start + state.pageSize);
  const totalPages = Math.ceil(students.length / state.pageSize);

  if (students.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${columns.length + 2}"><div class="empty-state">
      <div class="empty-icon">📋</div>
      <div class="empty-text">暂无学生数据，请点击「导入Excel」或「手动添加」</div>
    </div></td></tr>`;
  } else {
    tbody.innerHTML = pageData.map((s, idx) => {
      const seq = start + idx + 1;
      const checked = state.selectedStudentIds.has(s.id) ? 'checked' : '';
      return `
      <tr class="row-clickable">
        <td onclick="event.stopPropagation()"><input type="checkbox" class="row-checkbox" data-id="${s.id}" onchange="toggleSelectStudent(${s.id}, this)" ${checked}></td>
        <td class="row-seq">${seq}</td>
        ${columns.map(c => `<td onclick="${c === 'careerGoal' ? 'event.stopPropagation()' : `showStudentDetail(${s.id})`}">${c === 'careerGoal' ? renderCareerGoalCell(s) : renderCellValue(c, s[c])}</td>`).join('')}
      </tr>`;
    }).join('');
  }

  // 更新全选复选框状态
  const selectAllCb = document.getElementById('selectAllCheckbox');
  if (selectAllCb) {
    const pageIds = pageData.map(s => s.id);
    const allChecked = pageIds.length > 0 && pageIds.every(id => state.selectedStudentIds.has(id));
    selectAllCb.checked = allChecked;
  }

  // 更新导出选中按钮显示
  updateExportSelectedBtn();

  // 分页（带跳页功能）— 同时渲染上方和下方两个分页区域，均左对齐
  const pagTop = document.getElementById('studentPaginationTop');
  const pagBottom = document.getElementById('studentPaginationBottom');
  let pagHtml = '';
  if (totalPages > 1) {
    pagHtml += `<button onclick="changeStudentPage(${state.currentPage - 1})" ${state.currentPage <= 1 ? 'disabled' : ''}>上一页</button>`;

    // 智能页码显示：最多显示7个页码按钮
    const maxButtons = 7;
    let startPage = 1, endPage = totalPages;
    if (totalPages > maxButtons) {
      const half = Math.floor(maxButtons / 2);
      startPage = Math.max(1, state.currentPage - half);
      endPage = Math.min(totalPages, startPage + maxButtons - 1);
      if (endPage - startPage < maxButtons - 1) {
        startPage = Math.max(1, endPage - maxButtons + 1);
      }
    }

    if (startPage > 1) {
      pagHtml += `<button class="${1 === state.currentPage ? 'active' : ''}" onclick="changeStudentPage(1)">1</button>`;
      if (startPage > 2) pagHtml += `<span style="padding:0 4px;color:var(--text-muted)">…</span>`;
    }

    for (let i = startPage; i <= endPage; i++) {
      pagHtml += `<button class="${i === state.currentPage ? 'active' : ''}" onclick="changeStudentPage(${i})">${i}</button>`;
    }

    if (endPage < totalPages) {
      if (endPage < totalPages - 1) pagHtml += `<span style="padding:0 4px;color:var(--text-muted)">…</span>`;
      pagHtml += `<button class="${totalPages === state.currentPage ? 'active' : ''}" onclick="changeStudentPage(${totalPages})">${totalPages}</button>`;
    }

    pagHtml += `<button onclick="changeStudentPage(${state.currentPage + 1})" ${state.currentPage >= totalPages ? 'disabled' : ''}>下一页</button>`;
    // 跳页输入框
    pagHtml += `<span style="margin-left:8px;display:inline-flex;align-items:center;gap:4px;font-size:13px;color:var(--text-muted)">第<input type="number" min="1" max="${totalPages}" value="${state.currentPage}" style="width:50px;padding:2px 4px;border:1px solid var(--border);border-radius:4px;text-align:center" onchange="jumpToPage(this.value, ${totalPages})">页/共${totalPages}页</span>`;
  }
  if (pagTop) pagTop.innerHTML = pagHtml;
  if (pagBottom) pagBottom.innerHTML = pagHtml;
}

function jumpToPage(value, totalPages) {
  const page = parseInt(value);
  if (isNaN(page) || page < 1 || page > totalPages) return;
  changeStudentPage(page);
}

function renderCellValue(fieldKey, value) {
  if (value == null || value === '') {
    const defaults = { ethnicity: '汉族', gradeLevel: '本科', careerGoal: '暂未规划' };
    if (defaults[fieldKey] && state.studentFields.find(f => f.key === fieldKey)) return `<span class="text-muted">${defaults[fieldKey]}</span>`;
    return '-';
  }
  if (fieldKey === 'careerGoal') return `<span class="tag tag-blue">${value}</span>`;
  return escapeHtml(value);
}

// 生涯规划目标：单元格内即时编辑（点击变输入框，回车/失焦保存，Esc 取消）
function renderCareerGoalCell(s) {
  const val = String(s.careerGoal || '').trim() || '暂未规划';
  return `<span class="career-goal-cell" data-id="${s.id}" title="点击编辑生涯规划目标" onclick="startEditCareerGoal(${s.id}, this)">
    <span class="tag tag-blue" style="cursor:text;border-bottom:1px dashed currentColor">${escapeHtml(val)} ✎</span>
  </span>`;
}

function startEditCareerGoal(id, spanEl) {
  const s = state.students.find(x => x.id === id);
  if (!s) return;
  const val = String(s.careerGoal || '').trim();
  spanEl.classList.add('editing');
  spanEl.innerHTML = `<input type="text" class="input career-goal-input" value="${escapeHtml(val)}" list="careerGoalSuggestions"
    style="min-width:120px;width:150px;padding:3px 8px;font-size:13px"
    onkeydown="if(event.key==='Enter'){event.preventDefault();saveCareerGoal(${id}, this)}else if(event.key==='Escape'){cancelEditCareerGoal(${id})}"
    onblur="saveCareerGoal(${id}, this)">`;
  const inp = spanEl.querySelector('input');
  if (inp) { inp.focus(); inp.select(); }
}

async function saveCareerGoal(id, inputEl) {
  const spanEl = inputEl?.closest('.career-goal-cell');
  if (!spanEl || spanEl.dataset.saving === '1') return;
  const newVal = inputEl.value.trim();
  const s = state.students.find(x => x.id === id);
  if (!s) return;
  const oldVal = String(s.careerGoal || '').trim();
  if (newVal === oldVal) { cancelEditCareerGoal(id); return; }
  const oldGoal = getCareerGoalInfo(s).goal;
  // 有手动归类时原文变化不影响归类；否则按新原文自动归类
  const newGoal = getCareerGoalInfo({ ...s, careerGoal: newVal }).goal;
  const inModal = !!spanEl.closest('#modalContainer');
  spanEl.dataset.saving = '1';
  s.careerGoal = newVal;
  s.updatedAt = Date.now();
  await dbPut('students', s); // 自动触发云同步；学生信息页再次打开会从 db 读取到最新值
  const idx = state.students.findIndex(x => x.id === id);
  if (idx >= 0) state.students[idx] = s;
  showToast(inModal && newGoal !== oldGoal ? `已更新，归类调整为「${newGoal}」` : '生涯规划目标已更新', 'success');
  cancelEditCareerGoal(id);
  // 弹窗内编辑且归类发生变化：该学生已不属于当前查看的类目，按原范围重算名单与统计卡片
  if (inModal && newGoal !== oldGoal && state.careerGoalModalCtx) {
    const { goal, filters } = state.careerGoalModalCtx;
    showCareerGoalStudents(goal, filters);
    const careerContainer = document.getElementById('careerContent');
    if (careerContainer) renderCareerByLevel();
  }
}

function cancelEditCareerGoal(id) {
  const spanEl = document.querySelector(`.career-goal-cell[data-id="${id}"]`);
  if (!spanEl) return;
  const s = state.students.find(x => x.id === id);
  if (!s) return;
  const val = String(s.careerGoal || '').trim() || '暂未规划';
  spanEl.classList.remove('editing');
  spanEl.innerHTML = `<span class="tag tag-blue" style="cursor:text;border-bottom:1px dashed currentColor">${escapeHtml(val)} ✎</span>`;
}

// ========== 学生统计面板 ==========
function renderStudentStats(students) {
  const stats = computeStudentStats(students);
  return `
    <div class="stat-grid">
      ${renderStatCard('本科生', stats.undergraduate, 'stat-blue', '🎓')}
      ${renderStatCard('硕士研究生', stats.master, 'stat-green', '📚')}
      ${renderStatCard('博士研究生', stats.doctor, 'stat-orange', '🔬')}
    </div>
  `;
}

function renderStatCard(label, stat, color, icon) {
  if (!stat) return '';
  const ethnicEntries = Object.entries(stat.ethnicities).sort((a, b) => b[1] - a[1]);
  const ethnicChips = ethnicEntries.length
    ? ethnicEntries.map(([k, v]) => `<span class="eth-chip">${escapeHtml(k)} ${v}</span>`).join('')
    : '<span class="eth-chip">未填写</span>';
  const classEntries = Object.entries(stat.classes).sort((a, b) => b[1] - a[1]);
  const classChips = classEntries.length
    ? classEntries.map(([k, v]) => `<span class="eth-chip class-chip">${escapeHtml(k)} ${v}</span>`).join('')
    : '<span class="eth-chip">未分班</span>';
  return `
    <div class="stat-card ${color}">
      <div class="stat-main">
        <div class="stat-icon">${icon}</div>
        <div>
          <div class="stat-value">${stat.total}</div>
          <div class="stat-label">在校${label}总数</div>
        </div>
      </div>
      <div class="stat-detail">
        <span>男 ${stat.male}</span><span>女 ${stat.female}</span>
        <span>党员 ${stat.party}</span><span>团员 ${stat.league}</span><span>群众 ${stat.mass}</span>
      </div>
      <div class="stat-ethnic">
        <div class="stat-ethnic-title">各民族人数</div>
        <div class="stat-ethnic-chips">${ethnicChips}</div>
      </div>
      <div class="stat-ethnic">
        <div class="stat-ethnic-title">各班级人数</div>
        <div class="stat-ethnic-chips">${classChips}</div>
      </div>
    </div>
  `;
}

function computeStudentStats(students) {
  const classifyLevel = (val) => {
    const v = String(val || '').toLowerCase();
    if (v.includes('博士')) return 'doctor';
    if (v.includes('硕士')) return 'master';
    if (v.includes('本科')) return 'undergraduate';
    return null;
  };

  const classifyPolitical = (val) => {
    const v = String(val || '');
    if (v.includes('党员')) return 'party';
    if (v.includes('团')) return 'league';
    if (v === '群众') return 'mass';
    return 'other';
  };

  const result = {
    undergraduate: { total: 0, male: 0, female: 0, party: 0, league: 0, mass: 0, ethnicities: {}, classes: {} },
    master: { total: 0, male: 0, female: 0, party: 0, league: 0, mass: 0, ethnicities: {}, classes: {} },
    doctor: { total: 0, male: 0, female: 0, party: 0, league: 0, mass: 0, ethnicities: {}, classes: {} }
  };

  students.forEach(s => {
    const level = classifyLevel(s.gradeLevel);
    if (!level) return;
    const stat = result[level];
    stat.total++;

    const gender = String(s.gender || '');
    if (gender === '男') stat.male++;
    else if (gender === '女') stat.female++;

    const pol = classifyPolitical(s.politicalStatus);
    if (pol === 'party') stat.party++;
    else if (pol === 'league') stat.league++;
    else if (pol === 'mass') stat.mass++;

    const ethnic = String(s.ethnicity || '未填写');
    stat.ethnicities[ethnic] = (stat.ethnicities[ethnic] || 0) + 1;

    const className = String(s.className || '未分班').trim();
    stat.classes[className] = (stat.classes[className] || 0) + 1;
  });

  return result;
}

function changeStudentPage(page) {
  state.currentPage = page;
  // 直接渲染表格，不重新筛选（避免重置页码）
  renderStudentTable(state.filteredStudents);
}

// Excel 导入
function triggerStudentImport() {
  state.fileImportCallback = handleStudentExcelImport;
  document.getElementById('fileInput').click();
}

document.getElementById('fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  // 无论是否选择文件，都恢复默认 accept
  e.target.accept = '.xlsx,.xls,.csv';
  if (!file) return;
  if (state.fileImportCallback) {
    await state.fileImportCallback(file);
    state.fileImportCallback = null;
  }
  e.target.value = '';
});

// 修复/合并重复数据：按学号合并，学号缺失时按姓名合并
async function fixStudentData() {
  if (!confirm('将按「学号 → 姓名」合并重复的学生记录，重复项会被删除、字段会合并。确定继续？')) return;
  showLoading('正在修复重复数据...');
  try {
    const all = await dbGetAll('students');
    const before = all.length;
    if (before === 0) { hideLoading(); showToast('暂无学生数据', 'error'); return; }

    // 1) 按学号分组
    const byId = new Map();
    const noId = [];
    all.forEach(s => {
      const sid = normalizeStudentId(s.studentId);
      if (sid) { if (!byId.has(sid)) byId.set(sid, []); byId.get(sid).push(s); }
      else noId.push(s);
    });

    const keepers = [];
    const nameIndex = new Map();
    const mergeInto = (keeper, dup) => {
      Object.keys(dup).forEach(k => {
        if (SYSTEM_FIELDS.includes(k) || k === 'studentId') return;
        const v = dup[k];
        if (v !== '' && v != null && !keeper[k]) keeper[k] = v;
      });
    };

    // 2) 合并同学号的多条记录
    for (const [, list] of byId) {
      list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const keeper = list[0];
      for (let i = 1; i < list.length; i++) mergeInto(keeper, list[i]);
      keepers.push(keeper);
      const nm = String(keeper.name || '').trim();
      if (nm && !nameIndex.has(nm)) nameIndex.set(nm, keeper);
    }

    // 3) 无学号记录：按姓名并入已有 keeper，否则独立保留
    for (const s of noId) {
      const nm = String(s.name || '').trim();
      if (nm && nameIndex.has(nm)) {
        mergeInto(nameIndex.get(nm), s);
      } else {
        keepers.push(s);
        if (nm && !nameIndex.has(nm)) nameIndex.set(nm, s);
      }
    }

    // 4) 写回：删除被合并掉的记录
    const keeperIds = new Set(keepers.map(k => k.id));
    const toDelete = all.filter(s => !keeperIds.has(s.id));
    for (const d of toDelete) await dbDelete('students', d.id);
    for (const k of keepers) { k.updatedAt = k.updatedAt || Date.now(); await dbPut('students', k); }

    const after = keepers.length;
    state.students = keepers;
    await syncStudentFields(keepers);
    hideLoading();
    showToast(`数据修复完成：合并前 ${before} 条 → 合并后 ${after} 条，已移除 ${before - after} 条重复`, 'success');
    navigateTo('students');
  } catch (e) {
    hideLoading();
    console.error(e);
    showToast('修复失败：' + e.message, 'error');
  }
}

async function handleStudentExcelImport(file) {
  showLoading('正在解析Excel文件...');
  try {
    const data = await readExcelFile(file);
    if (!data || data.length === 0) {
      hideLoading();
      showToast('文件为空或格式不正确', 'error');
      return;
    }

    // 动态字段映射：识别Excel中所有列
    const mapped = data.map(row => mapStudentRowDynamic(row));
    const valid = mapped.filter(s => s.studentId || s.name);

    if (valid.length === 0) {
      hideLoading();
      showToast('未识别到有效学生数据：Excel 需至少包含「学号」或「姓名」列之一（仅有学号列也可上传）', 'error');
      return;
    }

    // 合并已有数据（按学号去重深合并）
    const existing = await dbGetAll('students');
    const existingById = {};
    existing.forEach(s => { existingById[normalizeStudentId(s.studentId)] = s; });

    // 先清理数据库中已有的重复学号（保留更新时间最晚的一条）
    const duplicates = new Map();
    existing.forEach(s => {
      const sid = normalizeStudentId(s.studentId);
      if (!sid) return;
      if (!duplicates.has(sid)) {
        duplicates.set(sid, []);
      }
      duplicates.get(sid).push(s);
    });
    for (const [sid, list] of duplicates) {
      if (list.length > 1) {
        list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        const keeper = list[0];
        // 合并重复记录中的非空字段
        for (let i = 1; i < list.length; i++) {
          const dup = list[i];
          Object.keys(dup).forEach(key => {
            if (SYSTEM_FIELDS.includes(key)) return;
            if (key === 'studentId') return;
            const val = dup[key];
            if (val !== '' && val != null && !keeper[key]) {
              keeper[key] = val;
            }
          });
        }
        keeper.updatedAt = Date.now();
        await dbPut('students', keeper);
        // 删除其余重复记录
        for (let i = 1; i < list.length; i++) {
          await dbDelete('students', list[i].id);
          delete existingById[normalizeStudentId(list[i].studentId)];
        }
        existingById[sid] = keeper;
      }
    }

    // 建立姓名索引（用于学号缺失时按姓名匹配）
    const existingByName = {};
    Object.values(existingById).forEach(s => {
      const nm = String(s.name || '').trim();
      if (nm && !existingByName[nm]) existingByName[nm] = s;
    });

    let newCount = 0, updateCount = 0;

    for (const student of valid) {
      const sid = normalizeStudentId(student.studentId);
      const nm = String(student.name || '').trim();
      // 优先按学号匹配，学号缺失时按姓名匹配
      let exist = (sid && existingById[sid]) || null;
      if (!exist && nm) exist = existingByName[nm] || null;

      if (exist) {
        // 深合并规则（与用户约定一致）：
        // ① 新表中某字段为空/缺失 → 保留原数据，绝不覆盖（mapStudentRowDynamic 已跳过空单元格，这里再兜底判断）
        // ② 新表字段有非空值 → 覆盖旧值
        // ③ 新表出现原数据没有的字段 → 追加
        const merged = { ...exist };
        Object.keys(student).forEach(key => {
          if (SYSTEM_FIELDS.includes(key)) return;
          const newVal = student[key];
          if (newVal !== '' && newVal != null) {
            merged[key] = newVal;
          }
        });
        merged.updatedAt = Date.now();
        await dbPut('students', merged);
        if (sid) existingById[sid] = merged;
        if (nm) existingByName[nm] = merged;
        updateCount++;
      } else {
        student.createdAt = Date.now();
        student.updatedAt = Date.now();
        if (sid) student.studentId = sid;
        await dbAdd('students', student);
        if (sid) existingById[sid] = student;
        if (nm) existingByName[nm] = student;
        newCount++;
      }
    }

    // 重新同步字段配置（根据所有学生数据）
    const updatedStudents = await dbGetAll('students');
    await syncStudentFields(updatedStudents);

    hideLoading();
    const finalCount = updatedStudents.length;
    showToast(`导入完成：新增 ${newCount} 人，合并更新 ${updateCount} 人，当前共 ${finalCount} 人，识别 ${state.studentFields.length} 个字段`, 'success');
    state.students = updatedStudents;
    navigateTo('students');
  } catch (err) {
    hideLoading();
    console.error(err);
    showToast('导入失败：' + err.message, 'error');
  }
}

function readExcelFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target.result, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        // 先读前 20 行（无表头）自动检测真正的表头行，兼容第一行是标题/空行/合并单元格的情况
        const preview = XLSX.utils.sheet_to_json(ws, { header: 1, range: 0, defval: '', raw: false });
        const headerIndex = findHeaderIndex(preview);
        // raw: false 保留 Excel 中显示的文本格式，避免长数字学号被转成数字格式
        const data = XLSX.utils.sheet_to_json(ws, { defval: '', raw: false, range: headerIndex });
        resolve(data);
      } catch (err) { reject(err); }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

// 读取 Excel 为原始二维数组（保留合并表头/多行文本，供获奖矩阵表解析）
function readExcelRaw(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target.result, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, range: 0, defval: '', raw: false });
        resolve(rows);
      } catch (err) { reject(err); }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function mapStudentRowDynamic(row) {
  const result = {};

  // 遍历Excel中所有列，自动映射为字段
  Object.keys(row).forEach(colName => {
    const rawValue = row[colName];
    if (rawValue === '' || rawValue == null) return;

    const fieldKey = columnToFieldKey(colName);
    let value = rawValue;

    // 数值类型处理
    if (typeof value === 'number') {
      value = String(value);
    } else {
      value = String(value).trim();
    }

    // 如果同一字段出现多次，后面的覆盖前面的
    result[fieldKey] = value;
  });

  // 学号统一标准化，确保跨表格合并时不会因为空格/格式差异产生重复
  if (result.studentId) {
    result.studentId = normalizeStudentId(result.studentId);
  }

  // 注意：不设置任何字段默认值（尤其是民族）。
  // 之前的 ethnicity 默认'汉族'会在 Excel 缺民族列时把已有正确数据全部覆盖，属于严重 bug，已移除。
  // 字段缺失时保留为空，展示为「未填写」，绝不覆盖已有数据。

  return result;
}

// 手动添加/编辑
function showAddStudentForm() {
  state.editingStudentId = null;
  showStudentForm(null);
}

async function showEditStudentForm(id) {
  const student = await dbGet('students', id);
  state.editingStudentId = id;
  showStudentForm(student);
}

function showStudentForm(data) {
  const s = data || {};
  const modalBody = generateStudentFormHTML(s);
  showModal('学生信息' + (data ? '编辑' : '添加'), modalBody,
    `<button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="saveStudentForm()">保存</button>`);
}

function generateStudentFormHTML(s) {
  // 收集学生数据中已有的字段（包括未在字段配置中的）
  const allFieldKeys = new Set([
    ...state.studentFields.map(f => f.key),
    ...Object.keys(s).filter(k => !SYSTEM_FIELDS.includes(k))
  ]);

  // 确保核心字段存在
  const coreFields = ['studentId', 'name', 'gender', 'ethnicity', 'birthDate', 'gradeLevel', 'year', 'major', 'className', 'careerGoal', 'phone', 'address'];
  coreFields.forEach(k => { if (!allFieldKeys.has(k)) allFieldKeys.add(k); });

  // 按字段配置顺序排列
  const orderedKeys = [];
  state.studentFields.forEach(f => {
    if (allFieldKeys.has(f.key)) orderedKeys.push(f.key);
  });
  allFieldKeys.forEach(k => {
    if (!orderedKeys.includes(k)) orderedKeys.push(k);
  });

  const rows = [];
  let currentRow = [];

  orderedKeys.forEach((key, index) => {
    const field = state.studentFields.find(f => f.key === key);
    const label = field?.name || getFieldDisplayName(key);
    const value = s[key] || '';
    const isRequired = key === 'studentId' || key === 'name';
    const inputHtml = generateFormInput(key, value, field, isRequired);

    currentRow.push(`<div class="input-group"><label class="input-label">${label}${isRequired ? ' *' : ''}</label>${inputHtml}</div>`);

    // 学号姓名单独一行，其他字段每行2个
    if ((key === 'name') || currentRow.length >= 2) {
      rows.push(`<div class="form-row${currentRow.length >= 3 ? ' triple' : ''}">${currentRow.join('')}</div>`);
      currentRow = [];
    }
  });

  if (currentRow.length > 0) {
    rows.push(`<div class="form-row">${currentRow.join('')}</div>`);
  }

  return rows.join('');
}

function generateFormInput(key, value, field, isRequired) {
  const safeValue = escapeHtml(value);
  const id = `f_${key}`;

  // 特殊下拉字段
  const selectOptions = {
    gender: ['', '男', '女'],
    gradeLevel: ['本科', '硕士研究生', '博士研究生'],
    careerGoal: ['暂未规划', '考研', '考公', '就业求职', '出国留学'],
    politicalStatus: ['群众', '共青团员', '中共党员', '中共预备党员', '民主党派'],
    studentStatus: ['在读', '休学', '退学', '毕业', '结业']
  };

  if (selectOptions[key]) {
    return `<select class="select" id="${id}">${selectOptions[key].map(opt => `<option value="${opt}" ${value === opt ? 'selected' : ''}>${opt || '请选择'}</option>`).join('')}</select>`;
  }

  // 日期字段
  if (field?.type === 'date' || ['birthDate', 'enrollmentDate', 'graduationDate'].includes(key)) {
    return `<input type="date" class="input" id="${id}" value="${safeValue}">`;
  }

  // 数字字段
  if (field?.type === 'number') {
    return `<input type="number" class="input" id="${id}" value="${safeValue}">`;
  }

  // 默认文本
  return `<input type="text" class="input" id="${id}" value="${safeValue}" ${isRequired ? 'required' : ''}>`;
}

async function saveStudentForm() {
  const studentId = document.getElementById('f_studentId').value.trim();
  const name = document.getElementById('f_name').value.trim();
  if (!studentId || !name) { showToast('学号和姓名为必填项', 'error'); return; }

  const data = { studentId, name, updatedAt: Date.now() };

  // 收集所有动态字段
  state.studentFields.forEach(f => {
    if (SYSTEM_FIELDS.includes(f.key)) return;
    const el = document.getElementById(`f_${f.key}`);
    if (el) data[f.key] = el.value.trim();
  });

  // 收集学生对象中已有但字段配置中可能没有的字段（编辑时保留）
  if (state.editingStudentId) {
    const existing = await dbGet('students', state.editingStudentId);
    Object.keys(existing).forEach(key => {
      if (SYSTEM_FIELDS.includes(key) || data.hasOwnProperty(key)) return;
      const el = document.getElementById(`f_${key}`);
      if (el) data[key] = el.value.trim();
    });
  }

  // 不设置默认值：未填写的字段保留为空，展示「未填写」，保证数据真实

  if (state.editingStudentId) {
    const existing = await dbGet('students', state.editingStudentId);
    const merged = { ...existing };
    Object.keys(data).forEach(key => {
      if (data[key] === '') {
        // 空字符串是否删除？保留字段但值为空
        merged[key] = '';
      } else {
        merged[key] = data[key];
      }
    });
    merged.id = state.editingStudentId;
    await dbPut('students', merged);
    showToast('学生信息已更新', 'success');
  } else {
    data.createdAt = Date.now();
    await dbAdd('students', data);
    showToast('学生信息已添加', 'success');
  }

  closeModal();
  state.students = await dbGetAll('students');
  await syncStudentFields(state.students);
  navigateTo('students');
}

function deleteStudentConfirm(id) {
  showModal('确认删除', `<p style="font-size:14px;color:var(--text-body)">确定要删除该学生吗？删除后该学生的所有成绩和综测数据也将被删除，此操作不可撤销。</p>`,
    `<button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-danger" onclick="deleteStudent(${id})">确认删除</button>`);
}

async function deleteStudent(id) {
  // 删除关联成绩和综测
  const grades = await dbGetByIndex('grades', 'studentId', String(id));
  const assessments = await dbGetByIndex('assessments', 'studentId', String(id));
  for (const g of grades) await dbDelete('grades', g.id);
  for (const a of assessments) await dbDelete('assessments', a.id);
  await dbDelete('students', id);
  closeModal();
  showToast('已删除', 'success');
  state.students = await dbGetAll('students');
  navigateTo('students');
}

// 学生详情
async function showStudentDetail(id) {
  const student = await dbGet('students', id);
  if (!student) return;
  const grades = (await dbGetByIndex('grades', 'studentId', String(id))).filter(g => g && typeof g.weightedScore === 'number');
  const allAssess = await dbGetAll('assessments');
  const assessments = allAssess.filter(a => String(a.studentId) === String(id));
  // 该生获奖记录
  const allAwards = cleanAwards(await dbGetAll('awards'));
  // 先按奖项级别由高到低（国家级→省部级→校级→院级），同级再按获奖时间由新到旧
  const awardLvRank = v => { const i = AWARD_LEVELS.indexOf(v); return i < 0 ? 99 : i; };
  const awards = allAwards.filter(a => String(a.studentId) === String(id))
    .sort((a, b) => awardLvRank(a.awardLevel) - awardLvRank(b.awardLevel) || (b.awardDate || '').localeCompare(a.awardDate || ''));

  // 综测每学年排名：优先用导入的排名，无则按总分临时算
  const yearGroups = {};
  allAssess.forEach(a => { (yearGroups[a.academicYear] = yearGroups[a.academicYear] || []).push(a); });
  const assessRankMap = {};
  Object.keys(yearGroups).forEach(y => {
    const arr = yearGroups[y].slice().sort((x, yy) => (yy.totalScore || 0) - (x.totalScore || 0));
    arr.forEach((a, i) => { assessRankMap[String(a.studentId) + '_' + y] = (a.overallRank != null ? a.overallRank : i + 1); });
  });
  const assessmentRanks = assessments.map(a => ({ year: a.academicYear, major: a.major || '', score: a.totalScore, rank: a.overallRank != null ? a.overallRank : assessRankMap[String(id) + '_' + a.academicYear] })).sort((a, b) => b.year.localeCompare(a.year));

  // 学业排名（已存 overallRank）
  const academicRanks = grades.map(g => ({ semester: g.semester, score: g.weightedScore, rank: g.overallRank })).sort((a, b) => a.semester.localeCompare(b.semester));

  showModal(`${student.name} - 学生详情`, `
    ${renderStudentInfoGroups(student)}

    <div class="section-title">📊 学业排名（按学期）</div>
    ${academicRanks.length > 0 ? `
      <div class="table-wrapper">
        <table class="data-table">
          <thead><tr><th>学期</th><th>加权总分</th><th>排名</th></tr></thead>
          <tbody>
            ${academicRanks.map(r => `<tr><td>${r.semester}</td><td>${r.score != null ? r.score.toFixed(2) : '-'}</td><td><span class="tag ${r.rank && r.rank <= 3 ? 'tag-red' : 'tag-blue'}">${r.rank != null ? r.rank : '-'}</span></td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    ` : '<div class="empty-state"><div class="empty-text">暂无学业成绩数据</div></div>'}

    <div class="section-title">📋 综测排名（按学年，最新置顶）</div>
    ${assessmentRanks.length > 0 ? `
      <div class="table-wrapper">
        <table class="data-table">
          <thead><tr><th>学年</th><th>综测总分</th><th>排名</th></tr></thead>
          <tbody>
            ${assessmentRanks.map(r => `<tr><td>${r.year}</td><td>${r.score != null ? r.score.toFixed(2) : '-'}</td><td><span class="tag ${r.rank && r.rank <= 3 ? 'tag-red' : 'tag-blue'}">${r.rank != null ? r.rank : '-'}</span></td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    ` : '<div class="empty-state"><div class="empty-text">暂无综测数据</div></div>'}

    <div class="section-title" style="display:flex;align-items:center;justify-content:space-between;gap:12px">
      <span>🏅 获奖情况（共 ${awards.length} 项）</span>
      <button class="btn btn-sm btn-primary" onclick="openStudentAwardEdit(${id}, null)">➕ 添加获奖</button>
    </div>
    ${awards.length > 0 ? `
      <div class="table-wrapper">
        <table class="data-table">
          <thead><tr><th>级别</th><th>类型</th><th>奖项名称</th><th>获奖时间</th><th style="width:120px">操作</th></tr></thead>
          <tbody>
            ${awards.map(a => `<tr>
              <td><span class="tag ${a.awardLevel === '国家级' ? 'tag-red' : a.awardLevel === '省部级' ? 'tag-orange' : 'tag-blue'}">${a.awardLevel || '-'}</span></td>
              <td>${a.awardType || '-'}</td>
              <td>${escapeHtml(a.awardName || '-')}</td>
              <td>${a.awardDate || '-'}</td>
              <td style="white-space:nowrap"><button class="btn btn-sm btn-outline" onclick="openStudentAwardEdit(${id}, ${a.id})" style="padding:3px 8px;margin-right:4px">编辑</button><button class="btn btn-sm btn-outline" onclick="deleteStudentAward(${a.id}, ${id})" style="padding:3px 8px;color:var(--danger)">删除</button></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:6px">提示：若同一奖项因 Excel 单元格换行被拆成两条，可编辑其中一条补全名称，再删除多余的一条。</div>
    ` : '<div class="empty-state"><div class="empty-text">暂无获奖数据，可点击右上角「添加获奖」补录</div></div>'}
  `);
}

// ---------- 学生详情页：获奖记录增删改（改动自动同步云端并回流统计/明细）----------
async function openStudentAwardEdit(studentId, awardId) {
  const student = await dbGet('students', studentId);
  if (!student) return;
  const rec = awardId != null ? await dbGet('awards', awardId) : null;
  const isEdit = !!rec;
  const val = (k) => escapeHtml(rec && rec[k] != null ? rec[k] : '');
  const curLevel = rec ? rec.awardLevel : '校级';
  const curType = rec ? rec.awardType : '个人';
  showModal(isEdit ? '编辑获奖记录' : '添加获奖记录', `
    <div style="margin-bottom:12px;font-size:13px;color:var(--text-muted)">学生：<strong style="color:var(--text-title)">${escapeHtml(student.name)}</strong>${student.major ? '　' + escapeHtml(student.major) : ''}</div>
    <div style="display:flex;gap:12px;margin-bottom:12px">
      <div class="input-group" style="flex:1"><label class="input-label">获奖级别</label><select class="select" id="sa_level" style="width:100%">${AWARD_LEVELS.map(l => `<option value="${l}" ${curLevel === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="input-group" style="flex:1"><label class="input-label">类型</label><select class="select" id="sa_type" style="width:100%">${AWARD_TYPES.map(t => `<option value="${t}" ${curType === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    </div>
    <div class="input-group" style="margin-bottom:12px"><label class="input-label">奖项名称 *</label><input type="text" class="input" id="sa_name" value="${val('awardName')}" placeholder="如：一等奖学金" style="width:100%"></div>
    <div style="display:flex;gap:12px;margin-bottom:12px">
      <div class="input-group" style="flex:1"><label class="input-label">获奖时间</label><input type="text" class="input" id="sa_date" value="${val('awardDate')}" placeholder="如：2025-10" style="width:100%"></div>
      <div class="input-group" style="flex:1"><label class="input-label">备注</label><input type="text" class="input" id="sa_remark" value="${val('remark')}" style="width:100%"></div>
    </div>
    <p style="font-size:12px;color:var(--text-muted)">获奖时间留空时，若奖项名称中含日期会自动识别并拆分。</p>
  `, `<button class="btn btn-outline" onclick="showStudentDetail(${studentId})">取消</button><button class="btn btn-primary" onclick="saveStudentAwardEdit(${studentId}, ${awardId == null ? 'null' : awardId})">保存</button>`);
}

async function saveStudentAwardEdit(studentId, awardId) {
  const rawName = (document.getElementById('sa_name')?.value || '').trim();
  if (isNoAward(rawName)) { showToast('请填写有效的奖项名称（「无」或留空不算获奖）', 'error'); return; }
  const student = await dbGet('students', studentId);
  let date = (document.getElementById('sa_date')?.value || '').trim();
  let awardName = rawName;
  if (!date) {
    const ext = extractAwardDateFromText(awardName);
    if (ext.hit && ext.text && !isNoAward(ext.text)) { date = ext.date; awardName = ext.text; }
  }
  const old = awardId != null ? await dbGet('awards', awardId) : null;
  const base = {
    studentId: String(studentId),
    studentName: student ? student.name : (old ? old.studentName : ''),
    major: student ? (student.major || '') : (old ? old.major || '' : ''),
    className: student ? (student.className || '') : (old ? old.className || '' : ''),
    awardLevel: document.getElementById('sa_level')?.value || '校级',
    awardType: document.getElementById('sa_type')?.value || '个人',
    awardName,
    awardDate: date,
    remark: (document.getElementById('sa_remark')?.value || '').trim(),
    source: old ? (old.source || 'manual') : 'manual',
    updatedAt: Date.now()
  };
  if (old) await dbPut('awards', { ...old, ...base });
  else await dbAdd('awards', { ...base, academicYear: '', createdAt: Date.now() });
  await refreshAwardViews();
  showToast(old ? '已保存修改' : '已添加获奖记录', 'success');
  showStudentDetail(studentId);
}

async function deleteStudentAward(awardId, studentId) {
  const rec = await dbGet('awards', awardId);
  if (!rec) return;
  if (!confirm(`确认删除「${rec.awardName || '该奖项'}」这条获奖记录？`)) return;
  await dbDelete('awards', awardId);
  await refreshAwardViews();
  showToast('已删除', 'success');
  showStudentDetail(studentId);
}

// 详情页增删改后刷新获奖统计/明细视图（云同步由 dbAdd/dbPut/dbDelete 的 dataChanged 自动触发）
async function refreshAwardViews() {
  state.awards = await loadAwards();
  const tabEl = document.getElementById('awardTabContent');
  if (!tabEl) return;
  const sub = document.querySelector('#mainContent .card-subtitle');
  if (sub && sub.textContent.includes('获奖记录')) {
    const valid = cleanAwards(state.awards);
    const winnerCount = new Set(valid.map(a => a.studentId).filter(Boolean)).size;
    sub.textContent = `${valid.length} 条获奖记录 · ${winnerCount} 名学生获奖 · 支持全员 / 本科 / 硕博分口径统计`;
  }
  const activeTab = document.querySelector('#awardTabs .tab.active');
  if (activeTab && activeTab.textContent.includes('明细')) renderAwardList();
  else renderAwardStats();
}
async function toggleCoursePolicyPass(studentId, semester, courseName) {
  const grades = await dbGetByIndex('grades', 'studentId', String(studentId));
  const g = grades.find(x => x.semester === semester);
  if (!g) return;
  const course = (g.courses || []).find(c => c.name === courseName);
  if (!course) return;
  course.policyPass = !course.policyPass;
  await dbPut('grades', { ...g, courses: g.courses, updatedAt: Date.now() });
  showToast(course.policyPass ? '已标记为政策及格' : '已取消政策及格标记', 'success');
  showStudentDetail(studentId);
  // 如果在成绩管理页，刷新统计面板
  const panel = document.getElementById('gradeStatsPanel');
  if (panel) {
    const excludeNames = state.gradeExcludeCourses?.[semester] || [];
    panel.outerHTML = renderGradeStatsPanel(semester, excludeNames);
  }
}

function renderStudentInfoGroups(student) {
  // 收集学生所有字段（排除系统字段）
  const allKeys = Object.keys(student).filter(k => !SYSTEM_FIELDS.includes(k));

  // 按分组归类
  const groups = {};
  Object.keys(FIELD_GROUPS).forEach(g => groups[g] = []);

  allKeys.forEach(key => {
    let assigned = false;
    for (const [groupName, fields] of Object.entries(FIELD_GROUPS)) {
      if (fields.includes(key)) {
        groups[groupName].push(key);
        assigned = true;
        break;
      }
    }
    if (!assigned) groups['其他信息'].push(key);
  });

  let html = '';
  Object.entries(groups).forEach(([groupName, keys]) => {
    if (keys.length === 0) return;
    html += `<div class="section-title" style="margin-top:16px;margin-bottom:10px">${groupName}</div>`;
    html += `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin-bottom:16px">`;
    keys.forEach(key => {
      const label = getFieldDisplayName(key);
      let value = student[key];
      if (value === '' || value == null) {
        const defaults = { ethnicity: '汉族', gradeLevel: '本科', careerGoal: '暂未规划' };
        value = defaults[key] || '-';
      }

      // 标签化展示
      if (key === 'careerGoal') value = `<span class="tag tag-blue">${value}</span>`;
      else if (key === 'politicalStatus' && value === '中共党员') value = `<span class="tag tag-red">${value}</span>`;
      else value = escapeHtml(value);

      html += `<div class="info-group"><span class="info-label">${label}</span><span class="info-value">${value}</span></div>`;
    });
    html += `</div>`;
  });

  return html;
}

function parseExcludeRules(excludeNames = []) {
  const nameSet = new Set();
  const typeSet = new Set();
  excludeNames.forEach(x => {
    const s = String(x);
    if (s.startsWith('TYPE:')) typeSet.add(s.slice(5));
    else nameSet.add(s);
  });
  return { nameSet, typeSet };
}

function isCourseExcluded(c, nameSet, typeSet) {
  if (nameSet && nameSet.has(c.name)) return true;
  if (typeSet && typeSet.has(c.courseType || '其他')) return true;
  return false;
}

function calcWeightedAvg(courses, opts = {}) {
  if (!courses || courses.length === 0) return null;
  const { nameSet, typeSet } = parseExcludeRules(opts.excludeNames);
  let totalScore = 0, totalCredit = 0;
  courses.forEach(c => {
    if (isCourseExcluded(c, nameSet, typeSet)) return;
    const score = parseFloat(c.score);
    const credit = parseFloat(c.credit) || 1;
    if (!isNaN(score)) { totalScore += score * credit; totalCredit += credit; }
  });
  return totalCredit > 0 ? totalScore / totalCredit : null;
}

// 判断课程是否挂科（尊重政策及格）
function isCourseFailed(c) {
  if (c.policyPass) return false;
  const score = parseFloat(c.score);
  if (isNaN(score)) return false;
  if (score >= 60) return false;
  return true;
}

// 导出学生列表（全部）
async function exportStudentsList() {
  const students = state.students;
  if (students.length === 0) { showToast('暂无数据可导出', 'error'); return; }

  // 收集所有字段（按字段配置顺序）
  const fieldKeys = ['studentId', 'name', ...state.studentFields.map(f => f.key).filter(k => !SYSTEM_FIELDS.includes(k))];
  const uniqueKeys = [];
  fieldKeys.forEach(k => { if (!uniqueKeys.includes(k)) uniqueKeys.push(k); });

  const data = students.map(s => {
    const row = {};
    uniqueKeys.forEach(key => {
      row[getFieldDisplayName(key)] = s[key] || '';
    });
    return row;
  });

  exportToExcel(data, `学生列表_${formatDate(new Date())}.xlsx`, '学生列表');
  showToast(`已导出全部 ${students.length} 条数据`, 'success');
}

// 导出选中的学生
async function exportSelectedStudents() {
  if (state.selectedStudentIds.size === 0) { showToast('请先勾选要导出的学生', 'error'); return; }

  const selectedStudents = state.students.filter(s => state.selectedStudentIds.has(s.id));
  if (selectedStudents.length === 0) { showToast('未找到选中的学生数据', 'error'); return; }

  // 收集所有字段（按字段配置顺序）
  const fieldKeys = ['studentId', 'name', ...state.studentFields.map(f => f.key).filter(k => !SYSTEM_FIELDS.includes(k))];
  const uniqueKeys = [];
  fieldKeys.forEach(k => { if (!uniqueKeys.includes(k)) uniqueKeys.push(k); });

  const data = selectedStudents.map(s => {
    const row = {};
    uniqueKeys.forEach(key => {
      row[getFieldDisplayName(key)] = s[key] || '';
    });
    return row;
  });

  exportToExcel(data, `选中学生_${formatDate(new Date())}.xlsx`, '选中学生');
  showToast(`已导出选中的 ${selectedStudents.length} 条数据`, 'success');
}

// 全选/取消全选（当前页）
function toggleSelectAll(checkbox) {
  const start = (state.currentPage - 1) * state.pageSize;
  const pageData = state.filteredStudents.slice(start, start + state.pageSize);
  if (checkbox.checked) {
    pageData.forEach(s => state.selectedStudentIds.add(s.id));
  } else {
    pageData.forEach(s => state.selectedStudentIds.delete(s.id));
  }
  // 重新渲染表格以更新勾选状态
  renderStudentTable(state.filteredStudents);
}

// 单个选择/取消选择
function toggleSelectStudent(id, checkbox) {
  if (checkbox.checked) {
    state.selectedStudentIds.add(id);
  } else {
    state.selectedStudentIds.delete(id);
  }
  updateExportSelectedBtn();
  // 更新全选复选框
  const selectAllCb = document.getElementById('selectAllCheckbox');
  if (selectAllCb) {
    const start = (state.currentPage - 1) * state.pageSize;
    const pageData = state.filteredStudents.slice(start, start + state.pageSize);
    const allChecked = pageData.length > 0 && pageData.every(s => state.selectedStudentIds.has(s.id));
    selectAllCb.checked = allChecked;
  }
}

// 更新选中相关按钮（导出/编辑/删除）显示状态
function updateExportSelectedBtn() {
  const n = state.selectedStudentIds.size;
  const btn = document.getElementById('exportSelectedBtn');
  if (btn) {
    btn.style.display = n > 0 ? '' : 'none';
    btn.textContent = `📤 导出选中(${n})`;
  }
  const editBtn = document.getElementById('editSelectedBtn');
  if (editBtn) {
    editBtn.textContent = n > 1 ? `✏️ 编辑(请只勾1人)` : (n === 1 ? `✏️ 编辑(1人)` : `✏️ 编辑`);
    editBtn.title = n === 0 ? '请先勾选要编辑的学生' : '编辑勾选的学生';
  }
  const delBtn = document.getElementById('deleteSelectedBtn');
  if (delBtn) {
    delBtn.textContent = n > 0 ? `🗑️ 删除(${n})` : `🗑️ 删除`;
    delBtn.title = n === 0 ? '请先勾选要删除的学生' : '删除勾选的学生';
  }
}

// 编辑选中学生：选中一人时打开编辑表单
function editSelectedStudent() {
  const ids = [...state.selectedStudentIds];
  if (ids.length === 0) { showToast('请先勾选要编辑的学生', 'error'); return; }
  if (ids.length > 1) { showToast('编辑请只勾选一名学生（当前选中 ' + ids.length + ' 人）', 'warning'); return; }
  showEditStudentForm(ids[0]);
}

// 批量删除选中学生（含关联成绩/综测/获奖数据）
function deleteSelectedStudents() {
  const ids = [...state.selectedStudentIds];
  if (ids.length === 0) { showToast('请先勾选要删除的学生', 'error'); return; }
  const names = ids.map(id => (state.students.find(s => s.id === id) || {}).name).filter(Boolean);
  const preview = names.slice(0, 6).join('、') + (names.length > 6 ? ' 等' : '');
  showModal('确认批量删除', `<p style="font-size:14px;color:var(--text-body)">确定要删除选中的 <strong>${ids.length}</strong> 名学生吗？<br><span style="color:var(--text-muted)">${escapeHtml(preview)}</span><br>删除后这些学生的所有成绩、综测、获奖数据也将一并删除，此操作不可撤销。</p>`,
    `<button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-danger" onclick="confirmDeleteSelected()">确认删除 ${ids.length} 人</button>`);
}

async function confirmDeleteSelected() {
  const ids = [...state.selectedStudentIds];
  showLoading('正在删除...');
  try {
    for (const id of ids) {
      const sid = String(id);
      const grades = await dbGetByIndex('grades', 'studentId', sid);
      const assessments = await dbGetByIndex('assessments', 'studentId', sid);
      let awards = [];
      try { awards = await dbGetByIndex('awards', 'studentId', sid); } catch (e) { /* 兼容旧库无 awards 索引 */ }
      for (const g of grades) await dbDelete('grades', g.id);
      for (const a of assessments) await dbDelete('assessments', a.id);
      for (const w of awards) await dbDelete('awards', w.id);
      await dbDelete('students', id);
    }
    state.selectedStudentIds.clear();
    closeModal();
    hideLoading();
    showToast(`已删除 ${ids.length} 名学生`, 'success');
    state.students = await dbGetAll('students');
    navigateTo('students');
  } catch (err) {
    hideLoading();
    showToast('删除失败：' + err.message, 'error');
  }
}

// ---------- 字段管理器 ----------
function showFieldManager() {
  const allFields = [...state.studentFields];
  const coreKeys = CORE_FIELDS;

  const bodyHTML = `
    <div style="margin-bottom:16px">
      <div style="font-size:13px;color:var(--text-muted);margin-bottom:12px">
        勾选「显示在列表」的字段会出现在学生总览表中。核心字段（学号、姓名）不可删除，但可调整显示顺序和是否作为筛选器。
      </div>
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <input type="text" class="input" id="newFieldName" placeholder="输入新字段名称（如：入党时间）" style="flex:1">
        <button class="btn btn-outline" onclick="addCustomField()">➕ 添加字段</button>
      </div>
      <div class="table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:40px">排序</th>
              <th>字段名</th>
              <th style="width:80px">列表显示</th>
              <th style="width:80px">筛选器</th>
              <th style="width:60px">删除</th>
            </tr>
          </thead>
          <tbody id="fieldManagerBody">
            ${allFields.map((f, index) => renderFieldManagerRow(f, index, coreKeys)).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  showModal('字段管理', bodyHTML,
    `<button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="saveFieldManager()">保存设置</button>`);
}

function renderFieldManagerRow(field, index, coreKeys) {
  const isCore = coreKeys.includes(field.key);
  const isInList = state.studentListColumns.includes(field.key);
  return `
    <tr data-key="${field.key}">
      <td>
        <div style="display:flex;gap:4px;flex-direction:column">
          <button class="btn btn-sm btn-outline" onclick="moveField(${index}, -1)" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn btn-sm btn-outline" onclick="moveField(${index}, 1)" ${index >= state.studentFields.length - 1 ? 'disabled' : ''}>↓</button>
        </div>
      </td>
      <td>
        <input type="text" class="input field-name-input" data-key="${field.key}" value="${escapeHtml(field.name)}" ${isCore ? 'disabled' : ''} style="min-width:120px">
        ${isCore ? '<span style="font-size:12px;color:var(--text-muted)">核心字段</span>' : ''}
      </td>
      <td style="text-align:center">
        <input type="checkbox" class="field-show" data-key="${field.key}" ${isInList || isCore ? 'checked' : ''} ${isCore ? 'disabled' : ''}>
      </td>
      <td style="text-align:center">
        <input type="checkbox" class="field-filter" data-key="${field.key}" ${field.filterable !== false ? 'checked' : ''} ${isCore ? 'disabled' : ''}>
      </td>
      <td style="text-align:center">
        ${isCore ? '<span style="color:var(--text-muted)">-</span>' : `<button class="btn btn-sm btn-danger" onclick="deleteField('${field.key}')">删除</button>`}
      </td>
    </tr>
  `;
}

// 在重新渲染字段管理器表格前，保存当前勾选状态到 state
function saveCheckboxStateBeforeRerender() {
  // 保存列表显示勾选
  const checkedKeys = new Set();
  document.querySelectorAll('.field-show:checked').forEach(cb => {
    checkedKeys.add(cb.dataset.key);
  });
  // 核心字段始终显示
  CORE_FIELDS.forEach(k => checkedKeys.add(k));
  // 更新 studentListColumns：保留 checked 的，移除 unchecked 的
  state.studentListColumns = state.studentListColumns.filter(k => checkedKeys.has(k));
  // 添加新勾选的
  checkedKeys.forEach(k => {
    if (!state.studentListColumns.includes(k)) state.studentListColumns.push(k);
  });

  // 保存筛选器勾选
  document.querySelectorAll('.field-filter').forEach(cb => {
    const key = cb.dataset.key;
    const field = state.studentFields.find(f => f.key === key);
    if (field) field.filterable = cb.checked;
  });
}

function moveField(index, direction) {
  const newIndex = index + direction;
  if (newIndex < 0 || newIndex >= state.studentFields.length) return;
  // 先保存当前勾选状态
  saveCheckboxStateBeforeRerender();
  const temp = state.studentFields[index];
  state.studentFields[index] = state.studentFields[newIndex];
  state.studentFields[newIndex] = temp;
  // 重新渲染管理器
  const allFields = [...state.studentFields];
  document.getElementById('fieldManagerBody').innerHTML = allFields.map((f, i) => renderFieldManagerRow(f, i, CORE_FIELDS)).join('');
}

function addCustomField() {
  const input = document.getElementById('newFieldName');
  const name = input.value.trim();
  if (!name) { showToast('请输入字段名称', 'error'); return; }

  const key = columnToFieldKey(name);

  // 先保存当前勾选状态（在修改任何东西之前）
  saveCheckboxStateBeforeRerender();

  const existingField = state.studentFields.find(f => f.key === key);
  if (existingField) {
    // 字段已存在：自动开启列表显示
    if (!state.studentListColumns.includes(key)) {
      state.studentListColumns.push(key);
    }
    input.value = '';
    const allFields = [...state.studentFields];
    document.getElementById('fieldManagerBody').innerHTML = allFields.map((f, i) => renderFieldManagerRow(f, i, CORE_FIELDS)).join('');
    showToast(`字段「${existingField.name}」已存在，已自动开启列表显示`, 'success');
    return;
  }

  state.studentFields.push({
    key,
    name,
    system: false,
    type: 'text',
    filterable: true,
    showInList: true
  });
  // 新字段自动加入列表显示
  if (!state.studentListColumns.includes(key)) {
    state.studentListColumns.push(key);
  }

  input.value = '';
  const allFields = [...state.studentFields];
  document.getElementById('fieldManagerBody').innerHTML = allFields.map((f, i) => renderFieldManagerRow(f, i, CORE_FIELDS)).join('');
  showToast(`字段「${name}」已添加`, 'success');
}

function deleteField(key) {
  if (!confirm(`确定删除字段「${getFieldDisplayName(key)}」吗？该字段在学生数据中的值仍会保留，只是不再作为独立字段管理。`)) return;
  // 先保存当前勾选状态
  saveCheckboxStateBeforeRerender();
  state.studentFields = state.studentFields.filter(f => f.key !== key);
  state.studentListColumns = state.studentListColumns.filter(c => c !== key);
  const allFields = [...state.studentFields];
  document.getElementById('fieldManagerBody').innerHTML = allFields.map((f, i) => renderFieldManagerRow(f, i, CORE_FIELDS)).join('');
}

async function saveFieldManager() {
  // 读取所有字段名称
  document.querySelectorAll('.field-name-input').forEach(input => {
    const key = input.dataset.key;
    const field = state.studentFields.find(f => f.key === key);
    if (field && !CORE_FIELDS.includes(key)) {
      field.name = input.value.trim() || field.name;
    }
  });

  // 读取列表显示设置（核心字段始终显示）
  state.studentListColumns = [...CORE_FIELDS];
  document.querySelectorAll('.field-show:checked').forEach(cb => {
    const key = cb.dataset.key;
    if (!state.studentListColumns.includes(key)) state.studentListColumns.push(key);
  });

  // 读取筛选器设置
  document.querySelectorAll('.field-filter').forEach(cb => {
    const key = cb.dataset.key;
    const field = state.studentFields.find(f => f.key === key);
    if (field) field.filterable = cb.checked;
  });

  await saveStudentFieldConfig();
  closeModal();
  showToast('字段设置已保存', 'success');
  navigateTo('students');
}

// 成绩统计辅助函数
function getGradeStudent(grade) {
  return state.students.find(s => String(s.id) === String(grade.studentId));
}

function calcSemesterStats(semester, excludeNames = []) {
  const semGrades = state.grades.filter(g => g.semester === semester);
  const classStats = {};
  const failedStudents = new Set();
  const warningStudents = new Set();
  const studentSet = new Set();
  const { nameSet, typeSet } = parseExcludeRules(excludeNames);

  semGrades.forEach(g => {
    const student = getGradeStudent(g);
    if (!student) return;
    studentSet.add(String(g.studentId));
    const className = student.className || '未分班';
    if (!classStats[className]) {
      classStats[className] = { count: 0, totalScore: 0, totalCredit: 0 };
    }
    classStats[className].count++;

    let failCount = 0;
    (g.courses || []).forEach(c => {
      if (isCourseExcluded(c, nameSet, typeSet)) return;
      const score = parseFloat(c.score);
      const credit = parseFloat(c.credit) || 1;
      if (!isNaN(score)) {
        classStats[className].totalScore += score * credit;
        classStats[className].totalCredit += credit;
      }
      if (isCourseFailed(c)) failCount++;
    });

    if (failCount >= 1) failedStudents.add(String(g.studentId));
    if (failCount >= 2) warningStudents.add(String(g.studentId));
  });

  const classAvgs = Object.entries(classStats).map(([className, s]) => ({
    className,
    count: s.count,
    avg: s.totalCredit > 0 ? s.totalScore / s.totalCredit : null
  })).sort((a, b) => (b.avg || 0) - (a.avg || 0));

  return {
    totalStudents: studentSet.size,
    classAvgs,
    failedCount: failedStudents.size,
    warningCount: warningStudents.size
  };
}

function renderGradeStatsPanel(semester, excludeNames = []) {
  const stats = calcSemesterStats(semester, excludeNames);
  const allCourses = [...new Set(state.grades.filter(g => g.semester === semester).flatMap(g => (g.courses || []).map(c => c.name)))].sort();

  return `
    <div class="grade-stats-panel" id="gradeStatsPanel">
      <div class="grade-stats-header">
        <select class="select" id="gradeStatsSemester" onchange="changeGradeStatsSemester()">
          ${[...new Set(state.grades.map(g => g.semester))].sort().reverse().map(s => `<option value="${s}" ${s === semester ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <button class="btn btn-outline" onclick="openExcludeCoursesModal('${semester}')">⚙️ 剔除课程</button>
      </div>
      <div class="grade-stats-grid">
        <div class="grade-stat-card">
          <div class="grade-stat-value">${stats.totalStudents}</div>
          <div class="grade-stat-label">参与统计人数</div>
        </div>
        <div class="grade-stat-card warn-red">
          <div class="grade-stat-value">${stats.failedCount}</div>
          <div class="grade-stat-label">挂科人数</div>
        </div>
        <div class="grade-stat-card warn-orange">
          <div class="grade-stat-value">${stats.warningCount}</div>
          <div class="grade-stat-label">学业预警人数</div>
        </div>
      </div>
      ${excludeNames.length > 0 ? `<div class="grade-exclude-tip">已剔除：${excludeNames.map(escapeHtml).join('、')}</div>` : ''}
      <div class="grade-class-avg">
        <div class="grade-class-avg-title">各班级加权平均分</div>
        <div class="grade-class-avg-list">
          ${stats.classAvgs.map(c => `
            <div class="grade-class-avg-item">
              <span class="grade-class-name">${escapeHtml(c.className)}</span>
              <span class="grade-class-count">${c.count}人</span>
              <span class="grade-class-score">${c.avg?.toFixed(2) || '-'}</span>
            </div>
          `).join('') || '<div class="empty-text">暂无班级数据</div>'}
        </div>
      </div>
    </div>
  `;
}

function changeGradeStatsSemester() {
  const semester = document.getElementById('gradeStatsSemester').value;
  const excludeNames = state.gradeExcludeCourses?.[semester] || [];
  const panel = document.getElementById('gradeStatsPanel');
  if (panel) panel.outerHTML = renderGradeStatsPanel(semester, excludeNames);
}

function openExcludeCoursesModal(semester) {
  const semesterGrades = state.grades.filter(g => g.semester === semester);
  const allCourses = [...new Set(semesterGrades.flatMap(g => (g.courses || []).map(c => c.name)))].sort();
  const allTypes = [...new Set(semesterGrades.flatMap(g => (g.courses || []).map(c => c.courseType || '其他')))].sort();
  const selected = new Set(state.gradeExcludeCourses?.[semester] || []);

  const courseListHtml = allCourses.length
    ? allCourses.map(c => `
        <label class="exclude-check-item">
          <input type="checkbox" value="${escapeHtml(c)}" class="exclude-course-cb" ${selected.has(c) ? 'checked' : ''}>
          <span>${escapeHtml(c)}</span>
        </label>
      `).join('')
    : '<div class="empty-text">本学期暂无课程名称数据</div>';

  const typeListHtml = allTypes.length
    ? allTypes.map(t => `
        <label class="exclude-check-item">
          <input type="checkbox" value="TYPE:${escapeHtml(t)}" class="exclude-course-type-cb" ${selected.has(`TYPE:${t}`) ? 'checked' : ''}>
          <span>${escapeHtml(t)}</span>
        </label>
      `).join('')
    : '<div class="empty-text">本学期暂无课程类型数据</div>';

  showModal('剔除课程（不参与统计）', `
    <div style="max-height:420px;overflow-y:auto;padding:4px">
      <div class="exclude-section">
        <div class="exclude-section-title">按课程名称剔除</div>
        <div class="exclude-check-list">${courseListHtml}</div>
      </div>
      <div class="exclude-section" style="margin-top:12px">
        <div class="exclude-section-title">按课程类型剔除</div>
        <div class="exclude-check-list">${typeListHtml}</div>
      </div>
    </div>
  `, `
    <button class="btn btn-outline" onclick="closeModal()">取消</button>
    <button class="btn btn-primary" onclick="saveExcludeCourses('${semester}')">确定</button>
  `);
}

function saveExcludeCourses(semester) {
  const courseNames = [...document.querySelectorAll('.exclude-course-cb:checked')].map(cb => cb.value);
  const courseTypes = [...document.querySelectorAll('.exclude-course-type-cb:checked')].map(cb => cb.value);
  const checked = [...courseNames, ...courseTypes];
  if (!state.gradeExcludeCourses) state.gradeExcludeCourses = {};
  state.gradeExcludeCourses[semester] = checked;
  closeModal();
  const panel = document.getElementById('gradeStatsPanel');
  if (panel) panel.outerHTML = renderGradeStatsPanel(semester, checked);
  // 如果当前在排名页，同时刷新排名
  if (document.getElementById('gradeRankBody')) updateGradeRanking();
  showToast('已更新剔除课程，统计已重新计算', 'success');
}

// ---------- 学业成绩 ----------
// ---------- 学业成绩（排名制） ----------
MODULE_RENDERERS.grades = async function(container) {
  state.grades = (await dbGetAll('grades')).filter(g => g && typeof g.weightedScore === 'number');
  state.students = await dbGetAll('students');
  state.assessments = await dbGetAll('assessments');

  const semesters = [...new Set(state.grades.map(g => g.semester))].sort();
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">学业成绩 · 排名管理</div>
          <div class="card-subtitle">${state.grades.length} 条排名记录 · ${semesters.length} 个学期</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" onclick="triggerGradeRankImport()">📥 导入成绩排名</button>
          <button class="btn btn-outline" onclick="exportGradeRanking()">📤 导出排名</button>
        </div>
      </div>
      <div class="tabs" id="gradeTabs">
        <button class="tab active" onclick="switchGradeTab('ranking', this)">成绩排名</button>
        <button class="tab" onclick="switchGradeTab('trend', this)">趋势分析</button>
      </div>
      <div id="gradeTabContent"></div>
    </div>
  `;
  renderGradeRanking();
};

function switchGradeTab(tab, btn) {
  document.querySelectorAll('#gradeTabs .tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  if (tab === 'ranking') renderGradeRanking();
  else if (tab === 'trend') renderGradeTrend();
}

function triggerGradeRankImport() {
  state.fileImportCallback = handleGradeExcelImport;
  document.getElementById('fileInput').click();
}

function renderGradeRanking() {
  const container = document.getElementById('gradeTabContent');
  const semesters = [...new Set(state.grades.map(g => g.semester))].sort();
  if (semesters.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="empty-icon">📊</div><div class="empty-text">暂无成绩排名数据，请点击「导入成绩排名」</div></div>';
    return;
  }
  container.innerHTML = `
    <div class="filter-bar">
      <select class="select" id="gradeSemester" onchange="updateGradeRanking()">
        ${semesters.map(s => `<option value="${s}">${s}</option>`).join('')}
      </select>
      <select class="select" id="gradeYearFilter" onchange="updateGradeRanking()">
        <option value="">全部年级</option>
        ${[...new Set(state.students.map(s => s.year).filter(Boolean))].sort().map(y => `<option value="${y}">${y}</option>`).join('')}
      </select>
      <select class="select" id="gradeClassFilter" onchange="updateGradeRanking()">
        <option value="">全部班级</option>
        ${[...new Set(state.students.map(s => s.className).filter(Boolean))].sort().map(c => `<option value="${c}">${c}</option>`).join('')}
      </select>
    </div>
    <div class="table-wrapper">
      <table class="data-table">
        <thead><tr><th>排名</th><th>学号</th><th>姓名</th><th>班级</th><th>加权总分</th></tr></thead>
        <tbody id="gradeRankBody"></tbody>
      </table>
    </div>
  `;
  updateGradeRanking();
}

function updateGradeRanking() {
  const semester = document.getElementById('gradeSemester').value;
  const yearFilter = document.getElementById('gradeYearFilter')?.value || '';
  const classFilter = document.getElementById('gradeClassFilter')?.value || '';
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  let rows = state.grades.filter(g => g.semester === semester).map(g => {
    const st = studentMap[g.studentId];
    if (!st) return null;
    if (yearFilter && (st.year || '') !== yearFilter) return null;
    if (classFilter && st.className !== classFilter) return null;
    return { st, score: g.weightedScore, rank: g.overallRank };
  }).filter(Boolean);
  rows.sort((a, b) => ((a.rank != null ? a.rank : 9999) - (b.rank != null ? b.rank : 9999)) || ((b.score || 0) - (a.score || 0)));
  document.getElementById('gradeRankBody').innerHTML = rows.map((r, i) => `
    <tr class="row-clickable" title="点击查看 ${r.st.name} 的成绩趋势" onclick="navigateToTrend(${r.st.id})">
      <td><span class="tag ${i < 3 ? 'tag-red' : 'tag-blue'}">${r.rank != null ? r.rank : i + 1}</span></td>
      <td>${r.st.studentId}</td>
      <td>${r.st.name}</td>
      <td>${r.st.className || '-'}</td>
      <td style="font-weight:700">${r.score != null ? r.score.toFixed(2) : '-'}</td>
    </tr>
  `).join('') || '<tr><td colspan="5"><div class="empty-state"><div class="empty-text">该条件下暂无数据</div></div></td></tr>';
}

function renderGradeTrend() {
  const container = document.getElementById('gradeTabContent');
  if (state.grades.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="empty-icon">📈</div><div class="empty-text">暂无成绩排名数据</div></div>';
    return;
  }
  const rankChanges = computeClassRankChanges();
  container.innerHTML = `
    <div class="rank-change-grid">
      <div class="card" style="padding:16px">
        <div class="card-title">🏆 各班进步最大 Top5</div>
        <div class="card-subtitle" style="margin:4px 0 10px">对比口径：每位同学最近两个学期的排名变化（排名数字越小越靠前）</div>
        ${renderRankChangeTables(rankChanges, 'improve')}
      </div>
      <div class="card" style="padding:16px">
        <div class="card-title">📉 各班退步最大 Top5</div>
        <div class="card-subtitle" style="margin:4px 0 10px">对比口径：每位同学最近两个学期的排名变化（排名数字越小越靠前）</div>
        ${renderRankChangeTables(rankChanges, 'decline')}
      </div>
    </div>
    <div class="filter-bar">
      <input type="text" class="input" id="gradeTrendSearch" placeholder="🔍 输入姓名或学号搜索…" oninput="filterGradeTrendStudents()" style="min-width:180px" />
      ${trendFilterSelects('grade')}
      <select class="select" id="gradeTrendStudent" onchange="updateGradeTrend()" style="min-width:200px"></select>
      <button class="btn btn-outline" onclick="clearGradeTrendSearch()">清除</button>
    </div>
    <div class="chart-container"><canvas id="gradeTrendChart"></canvas></div>
    <div class="table-wrapper" style="margin-top:12px">
      <table class="data-table">
        <thead><tr><th>学期</th><th>加权总分</th><th>排名</th></tr></thead>
        <tbody id="gradeTrendBody"></tbody>
      </table>
    </div>
    <!-- 学业 vs 综测 并列对比（与上方趋势共用同一学生，无需重复搜索） -->
    <div style="margin-top:22px;padding-top:18px;border-top:2px solid var(--border-color)">
      <div class="card-title">🔀 学业 vs 综测 排名并列对比</div>
      <div class="card-subtitle" style="margin:4px 0 10px">与上方趋势图共用同一学生 · 学业排名（学期）与综测排名（对应学年）横向并列 · 位次差异 = 学业排名 − 综测排名（正数表示综测更靠前）</div>
      <div class="chart-container"><canvas id="trendCompareChart"></canvas></div>
      <div class="table-wrapper" style="margin-top:12px">
        <table class="data-table">
          <thead>${compareTableHead()}</thead>
          <tbody id="trendCompareBody"></tbody>
        </table>
      </div>
    </div>
  `;
  filterGradeTrendStudents();
}

// 趋势分析搜索栏：输入搜索 + 年级/专业/学历层次筛选（学业与综测共用）
function trendFilterSelects(prefix) {
  const grades = [...new Set(state.students.map(s => String(s.year || '').trim()).filter(Boolean))].sort().reverse();
  const majors = [...new Set(state.students.map(s => String(s.major || '').trim()).filter(Boolean))].sort();
  const levels = ['本科', '硕士研究生', '博士研究生'];
  return `
    <select class="select" id="${prefix}TrendLevelFilter" onchange="${prefix === 'grade' ? 'filterGradeTrendStudents' : 'filterAssessTrendStudents'}()" title="学历层次">
      <option value="">全部学历层次</option>
      ${levels.map(l => `<option value="${l}">${l}</option>`).join('')}
    </select>
    <select class="select" id="${prefix}TrendYearFilter" onchange="${prefix === 'grade' ? 'filterGradeTrendStudents' : 'filterAssessTrendStudents'}()" title="年级">
      <option value="">全部年级</option>
      ${grades.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('')}
    </select>
    <select class="select" id="${prefix}TrendMajorFilter" onchange="${prefix === 'grade' ? 'filterGradeTrendStudents' : 'filterAssessTrendStudents'}()" title="专业">
      <option value="">全部专业</option>
      ${majors.map(m => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('')}
    </select>
  `;
}

// 判断学生是否符合趋势页的年级/专业/学历层次筛选条件
function matchTrendFilters(s, prefix) {
  const level = document.getElementById(`${prefix}TrendLevelFilter`)?.value || '';
  const year = document.getElementById(`${prefix}TrendYearFilter`)?.value || '';
  const major = document.getElementById(`${prefix}TrendMajorFilter`)?.value || '';
  if (level && String(s.gradeLevel || '').trim() !== level) return false;
  if (year && String(s.year || '').trim() !== year) return false;
  if (major && String(s.major || '').trim() !== major) return false;
  return true;
}

// 根据搜索关键词+筛选条件过滤趋势分析的学生下拉列表
function renderTrendStudentOptions(keyword, prefix) {
  prefix = prefix || 'grade';
  const kw = (keyword || '').trim().toLowerCase();
  const list = state.students.filter(s => {
    if (!matchTrendFilters(s, prefix)) return false;
    if (!kw) return true;
    return String(s.studentId).toLowerCase().includes(kw) || String(s.name).toLowerCase().includes(kw);
  }).sort((a, b) => (a.className || '').localeCompare(b.className || ''));
  return list.map(s => `<option value="${s.id}">${(s.className || '')} ${s.name}（${s.studentId}）</option>`).join('');
}

function filterGradeTrendStudents() {
  const input = document.getElementById('gradeTrendSearch');
  const sel = document.getElementById('gradeTrendStudent');
  if (!input || !sel) return;
  const kw = input.value;
  sel.innerHTML = renderTrendStudentOptions(kw, 'grade');
  if (sel.options.length > 0) {
    sel.selectedIndex = 0;
    updateGradeTrend();
  } else {
    const body = document.getElementById('gradeTrendBody');
    if (body) body.innerHTML = '<tr><td colspan="3">未找到匹配的学生</td></tr>';
    const ctx = document.getElementById('gradeTrendChart');
    if (ctx && state.charts.gradeTrend) { state.charts.gradeTrend.destroy(); state.charts.gradeTrend = null; }
    const cbody = document.getElementById('trendCompareBody');
    if (cbody) cbody.innerHTML = '<tr><td colspan="7">未找到匹配的学生</td></tr>';
    const cctx = document.getElementById('trendCompareChart');
    if (cctx && state.charts.trendCompare) { state.charts.trendCompare.destroy(); state.charts.trendCompare = null; }
  }
}

function clearGradeTrendSearch() {
  const input = document.getElementById('gradeTrendSearch');
  if (input) input.value = '';
  ['gradeTrendLevelFilter', 'gradeTrendYearFilter', 'gradeTrendMajorFilter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  filterGradeTrendStudents();
  if (input) input.focus();
}

// 计算各班学期间排名进步/退步 Top5（对比每个学生最近两个有记录的学期）
function computeClassRankChanges() {
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  // 按班级归集每个学生的学期记录
  const byClass = {};
  state.grades.forEach(g => {
    const st = studentMap[g.studentId];
    if (!st) return;
    const cls = (st.className || '').trim() || '未分班';
    (byClass[cls] = byClass[cls] || []).push({ st, semester: g.semester, rank: g.overallRank });
  });
  const result = {};
  Object.keys(byClass).sort().forEach(cls => {
    const perStudent = {};
    byClass[cls].forEach(r => { (perStudent[r.st.id] = perStudent[r.st.id] || []).push(r); });
    const changes = [];
    Object.keys(perStudent).forEach(uid => {
      const list = perStudent[uid].sort((a, b) => a.semester.localeCompare(b.semester));
      if (list.length < 2) return;
      const prev = list[list.length - 2];
      const cur = list[list.length - 1];
      if (prev.rank == null || cur.rank == null) return;
      const delta = prev.rank - cur.rank; // 正值=进步（排名数字变小）
      if (delta === 0) return;
      changes.push({ id: cur.st.id, name: cur.st.name, delta, curRank: cur.rank, prevRank: prev.rank, prevSem: prev.semester, curSem: cur.semester });
    });
    const improvements = changes.filter(c => c.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 5);
    const declines = changes.filter(c => c.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 5);
    if (improvements.length || declines.length) result[cls] = { improvements, declines };
  });
  return result;
}

// 渲染进步/退步榜表格（按班级聚合）
function renderRankChangeTables(clsData, type) {
  const key = type === 'improve' ? 'improvements' : 'declines';
  const rows = [];
  Object.keys(clsData).sort().forEach(cls => {
    const arr = clsData[cls][key] || [];
    arr.forEach(c => {
      const diff = type === 'improve' ? c.delta : Math.abs(c.delta);
      const tagCls = type === 'improve' ? 'tag-green' : 'tag-red';
      const sign = type === 'improve' ? '▲' : '▼';
      rows.push(`<tr class="row-clickable" title="点击查看 ${c.name} 的成绩趋势" onclick="jumpToTrend('${c.id}')"><td>${cls}</td><td>${c.name}</td><td><span class="tag ${tagCls}">${sign}${diff}</span></td><td>${c.curRank}</td></tr>`);
    });
  });
  if (rows.length === 0) return '<div class="empty-text" style="padding:8px 0">暂无排名变化数据（需至少两个学期且含名次）</div>';
  return `<div class="table-wrapper"><table class="data-table"><thead><tr><th>班级</th><th>姓名</th><th>${type === 'improve' ? '进步名次' : '退步名次'}</th><th>当前排位</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

// 点击进步/退步榜单中的学生，定位到其成绩趋势
function jumpToTrend(studentId) {
  const input = document.getElementById('gradeTrendSearch');
  const sel = document.getElementById('gradeTrendStudent');
  if (!input || !sel) return;
  const st = (state.students || []).find(s => String(s.id) === String(studentId));
  if (!st) return;
  // 重置筛选条件，避免目标学生被隐藏
  ['gradeTrendLevelFilter', 'gradeTrendYearFilter', 'gradeTrendMajorFilter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  // 用学号精确搜索（学号唯一），自动选中该生并刷新趋势图
  input.value = st.studentId || st.name || '';
  filterGradeTrendStudents();
  if (sel.value !== String(studentId)) sel.value = String(studentId);
  updateGradeTrend();
  // 平滑滚动到趋势图，方便查看
  const chart = document.getElementById('gradeTrendChart');
  if (chart) chart.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// 从成绩排名列表点击学生，先切到趋势分析 tab，再定位到该生趋势
function navigateToTrend(studentId) {
  const trendBtn = document.querySelector('#gradeTabs .tab[onclick*="trend"]');
  if (trendBtn && !trendBtn.classList.contains('active')) trendBtn.click();
  // 切到趋势 tab 后 DOM 已同步渲染，直接跳转定位
  if (document.getElementById('gradeTrendSearch')) jumpToTrend(studentId);
}

function updateGradeTrend() {
  const sid = document.getElementById('gradeTrendStudent').value;
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  const st = studentMap[sid];
  const recs = state.grades.filter(g => String(g.studentId) === String(sid)).sort((a, b) => a.semester.localeCompare(b.semester));
  const labels = recs.map(r => r.semester);
  const scores = recs.map(r => r.weightedScore);
  const ranks = recs.map(r => r.overallRank);
  const body = document.getElementById('gradeTrendBody');
  if (body) body.innerHTML = recs.map(r => `<tr><td>${r.semester}</td><td>${r.weightedScore != null ? r.weightedScore.toFixed(2) : '-'}</td><td>${r.overallRank != null ? r.overallRank : '-'}</td></tr>`).join('') || '<tr><td colspan="3">暂无数据</td></tr>';
  const ctx = document.getElementById('gradeTrendChart');
  if (!ctx) return;
  if (state.charts.gradeTrend) state.charts.gradeTrend.destroy();
  state.charts.gradeTrend = new Chart(ctx.getContext('2d'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: '加权总分', data: scores, borderColor: '#1E4E8C', backgroundColor: 'rgba(30,78,140,0.1)', fill: true, tension: 0.3, yAxisID: 'y' },
        { label: '排名', data: ranks, borderColor: '#E53E3E', backgroundColor: 'transparent', tension: 0.3, yAxisID: 'y1' }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        y: { position: 'left', title: { display: true, text: '加权总分' } },
        y1: { position: 'right', title: { display: true, text: '排名' }, reverse: true, grid: { drawOnChartArea: false } }
      },
      plugins: { title: { display: true, text: (st ? st.name + ' ' : '') + '学业成绩趋势' } }
    }
  });
  // 联动刷新同页的「学业 vs 综测 并列对比」
  renderGradeCompareInto('trendCompareBody', 'trendCompareChart', 'trendCompare', sid);
}

// 从学期标签提取学年：2024-2025-1 → 2024-2025
function semesterToAcademicYear(semester) {
  const m = String(semester || '').match(/^(\d{4}-\d{4})/);
  return m ? m[1] : '';
}

// 计算某学生「学业 vs 综测」并列对比数据（纯逻辑，供趋势页与独立对比页复用）
function computeGradeCompareRows(sid) {
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  const st = studentMap[sid];
  if (!st) return { st: null, rows: [] };

  const gradeRecs = state.grades.filter(g => String(g.studentId) === String(sid)).sort((a, b) => a.semester.localeCompare(b.semester));
  const assessRecs = state.assessments.filter(a => String(a.studentId) === String(sid)).sort((a, b) => a.academicYear.localeCompare(b.academicYear));
  const gMap = {}; gradeRecs.forEach(r => { gMap[r.semester] = r; });
  const aMap = {}; assessRecs.forEach(r => { aMap[r.academicYear] = r; });

  // 该学生的年级/专业，用于无导入排名时按「同年级同专业」计算
  const stYear = String(st.year || '').trim();
  const stMajor = String(st.major || '').trim();
  const inSameScope = (s) => {
    if (!s) return false;
    if (stYear && String(s.year || '').trim() !== stYear) return false;
    if (stMajor && String(s.major || '').trim() !== stMajor) return false;
    return true;
  };

  // 学业排名：优先导入值；无则同学期、同年级同专业内按分数排名
  const gradeRankCache = {};
  function getGradeRank(sem) {
    const g = gMap[sem];
    if (!g) return null;
    if (g.overallRank != null) return g.overallRank;
    if (gradeRankCache[sem] != null) return gradeRankCache[sem];
    const peers = state.grades.filter(x => x.semester === sem && typeof x.weightedScore === 'number' && inSameScope(studentMap[x.studentId]))
      .sort((x, y) => (y.weightedScore || 0) - (x.weightedScore || 0));
    const idx = peers.findIndex(x => String(x.studentId) === String(sid));
    const r = idx >= 0 ? idx + 1 : null;
    gradeRankCache[sem] = r;
    return r;
  }
  // 综测排名：优先导入值；无则同学年、同年级同专业内按分数排名
  const assessRankCache = {};
  function getAssessRank(ay) {
    const a = aMap[ay];
    if (!a) return null;
    if (a.overallRank != null) return a.overallRank;
    if (assessRankCache[ay] != null) return assessRankCache[ay];
    const peers = state.assessments.filter(x => x.academicYear === ay && inSameScope(studentMap[x.studentId]))
      .sort((x, y) => (y.totalScore || 0) - (x.totalScore || 0));
    const idx = peers.findIndex(x => String(x.studentId) === String(sid));
    const r = idx >= 0 ? idx + 1 : null;
    assessRankCache[ay] = r;
    return r;
  }

  // 以「学期」为主线构建并列行：学业(该学期) + 综测(该学期所属学年)
  const rows = gradeRecs.map(g => {
    const ay = semesterToAcademicYear(g.semester);
    const a = aMap[ay] || null;
    return {
      semester: g.semester,
      academicYear: ay || a?.academicYear || '-',
      gScore: typeof g.weightedScore === 'number' ? g.weightedScore : null,
      gRank: getGradeRank(g.semester),
      aScore: a && typeof a.totalScore === 'number' ? a.totalScore : null,
      aRank: a ? getAssessRank(ay) : null
    };
  });
  // 补充：只有综测、没有对应学期学业记录的行（学年单独成行，学期列标注学年）
  assessRecs.forEach(a => {
    const covered = rows.some(r => r.academicYear === a.academicYear && r.aRank != null);
    if (!covered) {
      rows.push({
        semester: a.academicYear + '（学年）',
        academicYear: a.academicYear,
        gScore: null, gRank: null,
        aScore: typeof a.totalScore === 'number' ? a.totalScore : null,
        aRank: getAssessRank(a.academicYear)
      });
    }
  });
  rows.sort((a, b) => a.semester.localeCompare(b.semester));
  return { st, rows };
}

// 渲染对比表格 + 图表到指定容器（bodyId/canvasId/chartKey 支持趋势页与独立对比页复用）
function renderGradeCompareInto(bodyId, canvasId, chartKey, sid) {
  const { st, rows } = computeGradeCompareRows(sid);
  const body = document.getElementById(bodyId);
  const ctx = document.getElementById(canvasId);
  if (!st) {
    if (body) body.innerHTML = '<tr><td colspan="7">请选择学生</td></tr>';
    if (ctx && state.charts[chartKey]) { state.charts[chartKey].destroy(); state.charts[chartKey] = null; }
    return;
  }
  if (body) {
    body.innerHTML = rows.map(r => {
      let diff = '-';
      if (r.gRank != null && r.aRank != null) {
        const d = r.gRank - r.aRank;
        diff = d > 0 ? `<span style="color:#C53030;font-weight:700">+${d}</span>` : (d < 0 ? `<span style="color:#2F855A;font-weight:700">${d}</span>` : '0');
      }
      return `<tr>
        <td>${r.semester}</td>
        <td>${r.academicYear}</td>
        <td>${r.gScore != null ? r.gScore.toFixed(2) : '-'}</td>
        <td>${r.gRank != null ? `<span class="tag ${r.gRank <= 3 ? 'tag-red' : 'tag-blue'}">${r.gRank}</span>` : '-'}</td>
        <td>${r.aScore != null ? r.aScore.toFixed(2) : '-'}</td>
        <td>${r.aRank != null ? `<span class="tag ${r.aRank <= 3 ? 'tag-red' : 'tag-blue'}">${r.aRank}</span>` : '-'}</td>
        <td>${diff}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="7">暂无数据</td></tr>';
  }

  const labels = rows.map(r => r.semester);
  const gRankData = rows.map(r => r.gRank);
  const aRankData = rows.map(r => r.aRank);
  if (ctx) {
    if (state.charts[chartKey]) state.charts[chartKey].destroy();
    state.charts[chartKey] = new Chart(ctx.getContext('2d'), {
      type: 'line',
      data: { labels, datasets: [
        { label: '学业排名', data: gRankData, borderColor: '#1E4E8C', backgroundColor: '#1E4E8C', tension: 0.25, spanGaps: false, pointRadius: 4 },
        { label: '综测排名', data: aRankData, borderColor: '#E53E3E', backgroundColor: '#E53E3E', tension: 0.25, spanGaps: false, pointRadius: 4, borderDash: [5, 4] }
      ]},
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { y: { reverse: true, title: { display: true, text: '排名（越靠上越好）' }, ticks: { precision: 0 } } },
        plugins: { title: { display: true, text: (st ? st.name + ' ' : '') + '学业 vs 综测 排名并列对比' } }
      }
    });
  }
}

// 趋势页并列对比区块的表头
function compareTableHead() {
  return '<tr><th>学期</th><th>学年</th><th>学业总分</th><th>学业排名</th><th>综测总分</th><th>综测排名</th><th>位次差异</th></tr>';
}

async function handleGradeExcelImport(file) {
  showLoading('正在解析成绩排名Excel...');
  try {
    const data = await readExcelFile(file);
    if (!data || data.length === 0) { hideLoading(); showToast('文件为空或格式不正确', 'error'); return; }
    const first = data[0];
    const keys = Object.keys(first || {});
    const cleanKeys = keys.map(k => cleanColumnName(k));
    const colOf = (candidates) => {
      for (const c of candidates) {
        const cleanC = cleanColumnName(c);
        // 精确匹配清理后的列名
        const exact = keys.find(k => cleanColumnName(k) === cleanC);
        if (exact != null) return exact;
      }
      // 模糊匹配：清理后的候选被包含在列名中
      for (const c of candidates) {
        const cleanC = cleanColumnName(c);
        const hit = keys.find(k => cleanColumnName(k).includes(cleanC));
        if (hit != null) return hit;
      }
      return null;
    };
    const sidCol = colOf(['学号', '考号', '考生号', '学籍号']);
    const nameCol = colOf(['姓名', '学生姓名', '名字']);
    const semCol = colOf(['学期', '学年学期', '学期名称']);
    const scoreCol = colOf(['学分加权平均分', '加权总分', '学业加权总分', '加权平均成绩', '加权平均分', '总分', '成绩']) || keys.find(k => cleanColumnName(k).includes('分'));
    const rankCol = colOf(['排名', '总排名', '名次', '位次']);

    if (!scoreCol) {
      hideLoading();
      const headPreview = keys.slice(0, 10).join('、') || '（空）';
      showToast(`未能识别分数列。识别到的表头：${headPreview}。请检查表头是否包含“学分加权平均分”或“加权总分”等`, 'error');
      return;
    }
    if (!sidCol && !nameCol) {
      hideLoading();
      const headPreview = keys.slice(0, 10).join('、') || '（空）';
      showToast(`未能识别学号或姓名列。识别到的表头：${headPreview}`, 'error');
      return;
    }

    let semesterBase = '';
    if (!semCol) {
      hideLoading();
      const base = await showPromptModal('成绩导入', '表格中没有“学期”列，请手动输入本次导入的学期', '如：2025-2026-1', '2025-2026-1');
      showLoading('正在解析成绩排名Excel...');
      if (!base) { hideLoading(); return; }
      semesterBase = base.trim();
      if (!semesterBase) { hideLoading(); showToast('学期名称不能为空', 'error'); return; }
    }

    let useSemPrompt = false;
    if (semCol) {
      const sampleSem = String(data.find(r => r[semCol])?.[semCol] || '');
      const semNum = parseInt(sampleSem, 10);
      if (String(semNum) === sampleSem.replace(/\s/g, '') && [1, 2].includes(semNum)) {
        useSemPrompt = true;
        hideLoading();
        const base = await showPromptModal('成绩导入', '检测到学期列为数字 1/2，请输入学年基准', '如：2025-2026', '2025-2026');
        showLoading('正在解析成绩排名Excel...');
        if (!base) { hideLoading(); return; }
        semesterBase = base.trim();
        if (!/^\d{4}-\d{4}$/.test(semesterBase)) { hideLoading(); showToast('学年基准格式应为 2025-2026，请重新导入', 'error'); return; }
      }
    }

    const students = await dbGetAll('students');
    const bySid = {}, byName = {};
    students.forEach(s => { const sid = normalizeStudentId(s.studentId); if (sid) bySid[sid] = s; const nm = String(s.name || '').trim(); if (nm) byName[nm] = s; });
    const existing = await dbGetAll('grades');
    const existByKey = {};
    existing.forEach(g => { if (g && g.studentId && g.semester) existByKey[String(g.studentId) + '__' + g.semester] = g; });

    const toAdd = [], toUpdate = [];
    let unmatched = 0;
    const unmatchedSamples = [];
    for (const row of data) {
      const sidRaw = sidCol ? String(row[sidCol] || '') : '';
      const sid = normalizeStudentId(sidRaw);
      const nm = nameCol ? String(row[nameCol] || '').trim() : '';
      const student = (sid && bySid[sid]) || (nm && byName[nm]) || null;
      if (!student) {
        unmatched++;
        if (unmatchedSamples.length < 5) {
          const label = sid || nm || `行数据空(${Object.values(row).slice(0, 3).join(',')})`;
          unmatchedSamples.push(label);
        }
        continue;
      }
      let semester = semCol ? String(row[semCol] || '').trim() : semesterBase;
      if (useSemPrompt && semesterBase) { const n = parseInt(semester, 10); if ([1, 2].includes(n)) semester = semesterBase + '-' + n; }
      if (!semester) { unmatched++; continue; }
      const score = parseFloat(String(row[scoreCol] || '').replace(/[^\d.]/g, ''));
      const rank = rankCol ? parseInt(String(row[rankCol] || '').replace(/[^\d]/g, ''), 10) : null;
      if (isNaN(score)) { unmatched++; continue; }
      const key = String(student.id) + '__' + semester;
      const rec = { studentId: String(student.id), semester, weightedScore: score, overallRank: (rank && !isNaN(rank)) ? rank : null, className: student.className || '', updatedAt: Date.now() };
      if (existByKey[key]) { rec.id = existByKey[key].id; rec.createdAt = existByKey[key].createdAt || Date.now(); toUpdate.push(rec); }
      else { rec.createdAt = Date.now(); toAdd.push(rec); }
    }

    for (const rec of toUpdate) await dbPut('grades', rec);
    if (toAdd.length) await dbAddBatch('grades', toAdd);

    hideLoading();
    const headInfo = `识别列：学号=${sidCol || '无'}, 姓名=${nameCol || '无'}, 分数=${scoreCol || '无'}, 学期=${semCol || '无'}, 排名=${rankCol || '无'}`;
    console.log('[成绩导入]', headInfo, '数据行数', data.length, '未匹配样例', unmatchedSamples);
    let msg = `导入完成：新增 ${toAdd.length} 条，更新 ${toUpdate.length} 条`;
    if (unmatched > 0) {
      msg += `，${unmatched} 人未匹配（${unmatchedSamples.join('、')}等）。请确认「学生管理」中的学号/姓名与成绩表一致。`;
      if (unmatched === data.length) msg += '若刚导入学生信息，请强制刷新（Cmd+Shift+R / Ctrl+F5）后再试。';
    }
    showToast(msg, unmatched === data.length ? 'error' : (unmatched > 0 ? 'warning' : 'success'));
    state.grades = (await dbGetAll('grades')).filter(g => g && typeof g.weightedScore === 'number');
    navigateTo('grades');
  } catch (err) {
    hideLoading();
    console.error(err);
    showToast('导入失败：' + err.message, 'error');
  }
}

async function exportGradeRanking() {
  const semesters = [...new Set(state.grades.map(g => g.semester))].sort();
  if (semesters.length === 0) { showToast('暂无数据', 'error'); return; }
  const studentMap = {}; state.students.forEach(s => { studentMap[s.id] = s; });
  let all = [];
  for (const sem of semesters) {
    const recs = state.grades.filter(g => g.semester === sem).map(g => ({ st: studentMap[g.studentId], g })).filter(x => x.st)
      .sort((a, b) => ((a.g.overallRank != null ? a.g.overallRank : 9999) - (b.g.overallRank != null ? b.g.overallRank : 9999)) || ((b.g.weightedScore || 0) - (a.g.weightedScore || 0)));
    recs.forEach((x, i) => { all.push({ '学期': sem, '排名': x.g.overallRank != null ? x.g.overallRank : i + 1, '学号': x.st.studentId, '姓名': x.st.name, '班级': x.st.className || '', '加权总分': x.g.weightedScore != null ? x.g.weightedScore.toFixed(2) : '' }); });
    all.push({ '学期': '', '排名': '', '学号': '', '姓名': '', '班级': '', '加权总分': '' });
  }
  exportToExcel(all, `学业成绩排名_${formatDate(new Date())}.xlsx`, '学业成绩排名');
  showToast('已导出', 'success');
}
// ---------- 综测管理 ----------
MODULE_RENDERERS.assessment = async function(container) {
  state.assessments = await dbGetAll('assessments');
  state.students = await dbGetAll('students');
  const years = [...new Set(state.assessments.map(a => a.academicYear))].sort().reverse();
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">综合素质测评管理</div>
          <div class="card-subtitle">${state.assessments.length} 条综测记录 · ${years.length} 个学年</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" onclick="triggerAssessmentImport()">📥 导入综测Excel</button>
          <button class="btn btn-outline" onclick="exportAssessmentRanking()">📤 导出排名</button>
        </div>
      </div>
      <!-- 拖拽上传区 -->
      <div class="drop-zone" id="assessDropZone" style="margin:4px 16px 12px" onclick="triggerAssessmentImport()"
           ondragover="handleAssessDragOver(event)" ondragleave="handleAssessDragLeave(event)" ondrop="handleAssessDrop(event)">
        <div class="drop-icon">📊</div>
        <div class="drop-text">拖拽综测 Excel 到此处，或点击选择文件</div>
        <div class="drop-hint">上传后可选择年级、专业与学年</div>
      </div>
      <div class="tabs" id="assessTabs">
        <button class="tab active" onclick="switchAssessTab('ranking', this)">综测排名</button>
        <button class="tab" onclick="switchAssessTab('trend', this)">趋势分析</button>
      </div>
      <div id="assessTabContent"></div>
    </div>
  `;
  renderAssessRanking();
};

function switchAssessTab(tab, btn) {
  document.querySelectorAll('#assessTabs .tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  if (tab === 'ranking') renderAssessRanking();
  else if (tab === 'trend') renderAssessTrend();
}

function renderAssessRanking() {
  const container = document.getElementById('assessTabContent');
  const years = [...new Set(state.assessments.map(a => a.academicYear).filter(Boolean))].sort().reverse();
  const majors = [...new Set(state.assessments.map(a => a.major).filter(Boolean))].sort();
  // 年级：优先综测记录 grade，回退学生库 year（如 2025级）
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  const grades = [...new Set(state.assessments.map(a => {
    const st = studentMap[a.studentId];
    return String(a.grade || (st && st.year) || '').trim();
  }).filter(Boolean))].sort().reverse();
  // 学历层次：标准三档打底 + 学生库中出现的其他值，确保筛选始终可用
  const gradeLevels = [...new Set([
    '本科', '硕士研究生', '博士研究生',
    ...state.students.map(s => String(s.gradeLevel || '').trim())
  ].filter(Boolean))];
  if (years.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="empty-icon">📋</div><div class="empty-text">暂无综测数据，请点击「导入综测Excel」</div></div>';
    return;
  }
  container.innerHTML = `
    <div class="filter-bar">
      <select class="select" id="assessYear" onchange="updateAssessRanking()">
        ${years.map(y => `<option value="${y}">${y}</option>`).join('')}
      </select>
      <select class="select" id="assessGradeLevelFilter" onchange="updateAssessRanking()">
        <option value="">全部学历层次</option>
        ${gradeLevels.map(g => `<option value="${g}">${g}</option>`).join('')}
      </select>
      <select class="select" id="assessGradeFilter" onchange="updateAssessRanking()">
        <option value="">全部年级</option>
        ${grades.map(g => `<option value="${g}">${g}</option>`).join('')}
      </select>
      ${majors.length > 0 ? `<select class="select" id="assessMajorFilter" onchange="updateAssessRanking()">
        <option value="">全部专业</option>
        ${majors.map(m => `<option value="${m}">${m}</option>`).join('')}
      </select>` : ''}
    </div>
    <div class="table-wrapper">
      <table class="data-table">
        <thead><tr><th>排名</th><th>学号</th><th>姓名</th><th>班级</th><th>综测总分</th></tr></thead>
        <tbody id="assessRankBody"></tbody>
      </table>
    </div>
  `;
  updateAssessRanking();
}

function updateAssessRanking() {
  const year = document.getElementById('assessYear').value;
  const gradeLevelFilter = document.getElementById('assessGradeLevelFilter')?.value || '';
  const gradeFilter = document.getElementById('assessGradeFilter')?.value || '';
  const majorFilter = document.getElementById('assessMajorFilter')?.value || '';
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  let rows = state.assessments.filter(a => a.academicYear === year).map(a => {
    const st = studentMap[a.studentId];
    if (!st) return null;
    if (majorFilter && (a.major || '') !== majorFilter) return null;
    const grade = String(a.grade || st.year || '').trim();
    if (gradeFilter && grade !== gradeFilter) return null;
    if (gradeLevelFilter && String(st.gradeLevel || '').trim() !== gradeLevelFilter) return null;
    // 排名优先用导入值，无则按总分临时算
    return { st, score: a.totalScore, rank: a.overallRank };
  }).filter(Boolean);
  // 有导入排名时按排名升序；否则按总分降序
  const hasRank = rows.some(r => r.rank != null);
  rows.sort((a, b) => {
    if (hasRank) return ((a.rank != null ? a.rank : 9999) - (b.rank != null ? b.rank : 9999)) || ((b.score || 0) - (a.score || 0));
    return (b.score || 0) - (a.score || 0);
  });
  document.getElementById('assessRankBody').innerHTML = rows.map((r, i) => {
    const rankVal = r.rank != null ? r.rank : (i + 1);
    return `<tr class="row-clickable" onclick="showStudentDetail(${r.st.id})">
      <td><span class="tag ${rankVal <= 3 ? 'tag-red' : 'tag-blue'}">${rankVal}</span></td>
      <td>${r.st.studentId}</td>
      <td>${r.st.name}</td>
      <td>${r.st.className || '-'}</td>
      <td style="font-weight:700">${r.score != null ? r.score.toFixed(2) : '-'}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="5"><div class="empty-state"><div class="empty-text">暂无数据</div></div></td></tr>';
}

// 综测趋势 — 顶部各专业综测排名 Top5（仿学业成绩趋势分析结构）
function renderAssessTrend() {
  const container = document.getElementById('assessTabContent');
  if (state.assessments.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="empty-icon">📈</div><div class="empty-text">暂无综测数据</div></div>';
    return;
  }
  const top5 = computeMajorAssessTop5();
  container.innerHTML = `
    <div class="rank-change-grid">
      <div class="card" style="padding:16px">
        <div class="card-title">🏆 各专业综测排名 Top5</div>
        <div class="card-subtitle" style="margin:4px 0 10px">每个专业取最新学年、综测排名前 5 名（排名数字越小越靠前）</div>
        ${renderAssessTop5Tables(top5)}
      </div>
      <div class="card" style="padding:16px">
        <div class="card-title">📋 综测数据概览</div>
        <div class="card-subtitle" style="margin:4px 0 10px">按学年统计记录数与参考人数</div>
        ${renderAssessOverview()}
      </div>
    </div>
    <div class="filter-bar">
      <input type="text" class="input" id="assessTrendSearch" placeholder="🔍 输入姓名或学号搜索…" oninput="filterAssessTrendStudents()" style="min-width:180px" />
      ${trendFilterSelects('assess')}
      <select class="select" id="assessTrendStudent" onchange="updateAssessTrend()" style="min-width:200px"></select>
      <button class="btn btn-outline" onclick="clearAssessTrendSearch()">清除</button>
    </div>
    <div class="chart-container"><canvas id="assessTrendChart"></canvas></div>
    <div class="table-wrapper" style="margin-top:12px">
      <table class="data-table">
        <thead><tr><th>学年</th><th>专业</th><th>综测总分</th><th>排名</th></tr></thead>
        <tbody id="assessTrendBody"></tbody>
      </table>
    </div>
  `;
  filterAssessTrendStudents();
}

// 计算各专业最新学年综测排名 Top5
function computeMajorAssessTop5() {
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  // 按专业+学年分组
  const groups = {};
  state.assessments.forEach(a => {
    const st = studentMap[a.studentId];
    if (!st) return;
    const major = (a.major || st.major || '').trim() || '未分专业';
    const y = a.academicYear || '';
    const gk = major + '__' + y;
    (groups[gk] = groups[gk] || []).push({ st, a, major, year: y, rank: a.overallRank, score: a.totalScore });
  });
  // 每个专业取最新学年
  const latestByMajor = {};
  Object.values(groups).forEach(arr => {
    const major = arr[0].major;
    if (!latestByMajor[major] || arr[0].year > latestByMajor[major].year) latestByMajor[major] = { year: arr[0].year, list: arr };
    else if (arr[0].year === latestByMajor[major].year) latestByMajor[major].list.push(...arr);
  });
  const result = {};
  Object.keys(latestByMajor).sort().forEach(major => {
    const g = latestByMajor[major];
    // 有导入排名按排名升序，否则按总分降序
    const hasRank = g.list.some(x => x.rank != null);
    const sorted = g.list.slice().sort((a, b) => hasRank
      ? ((a.rank != null ? a.rank : 9999) - (b.rank != null ? b.rank : 9999)) || ((b.score || 0) - (a.score || 0))
      : (b.score || 0) - (a.score || 0));
    result[major] = { year: g.year, top: sorted.slice(0, 5).map((x, i) => ({ id: x.st.id, name: x.st.name, rank: x.rank != null ? x.rank : (i + 1), score: x.score })) };
  });
  return result;
}

// 渲染各专业 Top5 表格
function renderAssessTop5Tables(top5) {
  const majors = Object.keys(top5);
  if (majors.length === 0) return '<div class="empty-text" style="padding:8px 0">暂无综测排名数据</div>';
  return majors.map(major => {
    const g = top5[major];
    return `
      <div style="margin-bottom:14px">
        <div style="font-size:13px;font-weight:600;color:var(--primary);margin-bottom:6px">${major} <span style="font-weight:400;color:var(--text-muted)">(${g.year || '—'})</span></div>
        <div class="table-wrapper"><table class="data-table">
          <thead><tr><th>排名</th><th>姓名</th><th>综测总分</th></tr></thead>
          <tbody>
            ${g.top.map(t => `<tr class="row-clickable" title="点击查看 ${t.name} 综测趋势" onclick="jumpAssessTrend('${t.id}')"><td><span class="tag ${t.rank <= 3 ? 'tag-red' : 'tag-blue'}">${t.rank}</span></td><td>${t.name}</td><td style="font-weight:700">${t.score != null ? t.score.toFixed(2) : '-'}</td></tr>`).join('')}
          </tbody>
        </table></div>
      </div>
    `;
  }).join('');
}

// 综测数据概览（按学年）
function renderAssessOverview() {
  const byYear = {};
  state.assessments.forEach(a => {
    const y = a.academicYear || '未填学年';
    (byYear[y] = byYear[y] || []).push(a);
  });
  const years = Object.keys(byYear).sort().reverse();
  if (years.length === 0) return '<div class="empty-text" style="padding:8px 0">暂无数据</div>';
  return `<div class="table-wrapper"><table class="data-table">
    <thead><tr><th>学年</th><th>记录数</th><th>学生数</th><th>专业数</th></tr></thead>
    <tbody>${years.map(y => {
      const arr = byYear[y];
      return `<tr><td>${y}</td><td>${arr.length}</td><td>${new Set(arr.map(a => a.studentId)).size}</td><td>${new Set(arr.map(a => a.major).filter(Boolean)).size}</td></tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

// 根据搜索关键词+筛选条件过滤综测趋势学生下拉（学生库中有综测记录的学生）
function renderAssessTrendStudentOptions(keyword) {
  const kw = (keyword || '').trim().toLowerCase();
  const withData = new Set(state.assessments.map(a => String(a.studentId)));
  const list = state.students.filter(s => {
    if (!withData.has(String(s.id))) return false;
    if (!matchTrendFilters(s, 'assess')) return false;
    if (!kw) return true;
    return String(s.studentId).toLowerCase().includes(kw) || String(s.name).toLowerCase().includes(kw);
  }).sort((a, b) => (a.className || '').localeCompare(b.className || ''));
  return list.map(s => `<option value="${s.id}">${(s.className || '')} ${s.name}（${s.studentId}）</option>`).join('');
}

function filterAssessTrendStudents() {
  const input = document.getElementById('assessTrendSearch');
  const sel = document.getElementById('assessTrendStudent');
  if (!input || !sel) return;
  const kw = input.value;
  sel.innerHTML = renderAssessTrendStudentOptions(kw);
  if (sel.options.length > 0) {
    sel.selectedIndex = 0;
    updateAssessTrend();
  } else {
    const body = document.getElementById('assessTrendBody');
    if (body) body.innerHTML = '<tr><td colspan="4">未找到匹配的学生</td></tr>';
    const ctx = document.getElementById('assessTrendChart');
    if (ctx && state.charts.assessTrend) { state.charts.assessTrend.destroy(); state.charts.assessTrend = null; }
  }
}

function clearAssessTrendSearch() {
  const input = document.getElementById('assessTrendSearch');
  if (input) input.value = '';
  ['assessTrendLevelFilter', 'assessTrendYearFilter', 'assessTrendMajorFilter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  filterAssessTrendStudents();
  if (input) input.focus();
}

// 点击各专业 Top5 学生，定位到其综测趋势
function jumpAssessTrend(studentId) {
  const input = document.getElementById('assessTrendSearch');
  const sel = document.getElementById('assessTrendStudent');
  if (!input || !sel) return;
  const st = (state.students || []).find(s => String(s.id) === String(studentId));
  if (!st) return;
  ['assessTrendLevelFilter', 'assessTrendYearFilter', 'assessTrendMajorFilter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  input.value = st.studentId || st.name || '';
  filterAssessTrendStudents();
  if (sel.value !== String(studentId)) sel.value = String(studentId);
  updateAssessTrend();
  const chart = document.getElementById('assessTrendChart');
  if (chart) chart.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// 综测排名：按「学年+专业」分组算排名（用导入值优先）
function getAssessRankMap() {
  const rankMap = {};
  // 用学生所属专业补全记录缺失的 major
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  const groups = {};
  state.assessments.forEach(a => {
    const st = studentMap[a.studentId];
    const major = (a.major || (st && st.major) || '').trim() || '未分专业';
    const y = a.academicYear || '';
    const gk = y + '__' + major;
    (groups[gk] = groups[gk] || []).push(a);
  });
  Object.values(groups).forEach(arr => {
    const hasRank = arr.some(a => a.overallRank != null);
    const sorted = arr.slice().sort((x, z) => hasRank
      ? ((x.overallRank != null ? x.overallRank : 9999) - (z.overallRank != null ? z.overallRank : 9999)) || ((z.totalScore || 0) - (x.totalScore || 0))
      : (z.totalScore || 0) - (x.totalScore || 0));
    sorted.forEach((a, i) => { rankMap[String(a.studentId) + '__' + a.academicYear + '__' + (a.major || (studentMap[a.studentId] && studentMap[a.studentId].major) || '未分专业')] = a.overallRank != null ? a.overallRank : (i + 1); });
  });
  return rankMap;
}

function updateAssessTrend() {
  const sel = document.getElementById('assessTrendStudent');
  if (!sel) return;
  const sid = sel.value;
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });
  const st = studentMap[sid];
  const recs = state.assessments.filter(a => String(a.studentId) === String(sid)).sort((a, b) => a.academicYear.localeCompare(b.academicYear));
  const rankMap = getAssessRankMap();
  const labels = recs.map(r => r.academicYear);
  const scores = recs.map(r => r.totalScore);
  const ranks = recs.map(r => {
    if (r.overallRank != null) return r.overallRank;
    const major = (r.major || (st && st.major) || '未分专业').trim() || '未分专业';
    return rankMap[String(sid) + '__' + r.academicYear + '__' + major];
  });
  const body = document.getElementById('assessTrendBody');
  if (body) body.innerHTML = recs.map((r, i) => `<tr><td>${r.academicYear}</td><td>${r.major || (st && st.major) || '-'}</td><td>${r.totalScore != null ? r.totalScore.toFixed(2) : '-'}</td><td>${ranks[i] != null ? ranks[i] : '-'}</td></tr>`).join('') || '<tr><td colspan="4">暂无数据</td></tr>';
  const ctx = document.getElementById('assessTrendChart');
  if (ctx) {
    if (state.charts.assessTrend) state.charts.assessTrend.destroy();
    state.charts.assessTrend = new Chart(ctx.getContext('2d'), {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: '综测总分', data: scores, borderColor: '#38A169', backgroundColor: 'rgba(56,161,105,0.1)', fill: true, tension: 0.3, yAxisID: 'y' },
          { label: '排名', data: ranks, borderColor: '#E53E3E', tension: 0.3, yAxisID: 'y1' }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          y: { position: 'left', title: { display: true, text: '综测总分' } },
          y1: { position: 'right', title: { display: true, text: '排名' }, reverse: true, grid: { drawOnChartArea: false } }
        },
        plugins: { title: { display: true, text: (st ? st.name + ' ' : '') + '综测排名趋势' } }
      }
    });
  }
}
function triggerAssessmentImport() {
  state.fileImportCallback = handleAssessmentImport;
  document.getElementById('fileInput').click();
}

// 综测导入拖拽上传
function handleAssessDragOver(event) {
  event.preventDefault(); event.stopPropagation();
  event.currentTarget.classList.add('drag-over');
}
function handleAssessDragLeave(event) {
  event.preventDefault(); event.stopPropagation();
  event.currentTarget.classList.remove('drag-over');
}
function handleAssessDrop(event) {
  event.preventDefault(); event.stopPropagation();
  event.currentTarget.classList.remove('drag-over');
  const file = event.dataTransfer.files[0];
  if (!file) return;
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) { showToast('请拖入 Excel 文件（.xlsx/.xls/.csv）', 'error'); return; }
  handleAssessmentImport(file);
}

// 全局兜底：阻止把 Excel 拖到页面非拖放区时被浏览器直接打开/下载
document.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files') && !e.target.closest('.drop-zone')) e.preventDefault(); });

async function handleAssessmentImport(file) {
  showLoading('正在解析综测Excel...');
  try {
    const data = await readExcelFile(file);
    if (!data || data.length === 0) { hideLoading(); showToast('文件为空或表头识别失败', 'error'); return; }

    const keys = Object.keys(data[0] || {});
    // 用清理后的列名做候选匹配（兼容空格/不可见字符/别名）
    const colOf = (candidates) => {
      for (const c of candidates) {
        const hit = keys.find(k => cleanColumnName(k) === cleanColumnName(c));
        if (hit) return hit;
        const fuzzy = keys.find(k => cleanColumnName(k).includes(cleanColumnName(c)));
        if (fuzzy) return fuzzy;
      }
      return null;
    };
    const sidCol = colOf(['学号', '考号', '考生号', '学籍号']);
    const nameCol = colOf(['姓名', '学生姓名', '名字']);
    const rankCol = colOf(['排名', '名次', '位次', '总排名']);
    const scoreCol = colOf(['综测总分', '综合素质测评总分', '综合测评总分', '总分', '总成绩']) || keys.find(k => cleanColumnName(k).includes('总分'));

    if (!scoreCol) {
      hideLoading();
      showToast(`未能识别综测总分列。识别到的表头：${keys.slice(0, 12).join('、') || '（空）'}`, 'error');
      return;
    }
    if (!sidCol && !nameCol) {
      hideLoading();
      showToast(`未能识别学号或姓名列。识别到的表头：${keys.slice(0, 12).join('、') || '（空）'}`, 'error');
      return;
    }

    // 先读学生，供弹窗列出专业候选
    const students = await dbGetAll('students');
    // 从文件名猜测默认专业（如“25级行管综测”→ 含“行管”的已有专业）
    const fileName = file.name || '';
    let guessedMajor = '';
    const allMajors = [...new Set(students.map(s => String(s.major || '').trim()).filter(Boolean))];
    const hintMap = { '行管': ['行政管理', '行管'], '社保': ['社会保障'], '应急': ['应急管理'], '公管': ['公共管理'] };
    for (const [hint, names] of Object.entries(hintMap)) {
      if (fileName.includes(hint)) { const m = names.find(n => allMajors.some(am => am.includes(n))); if (m) { guessedMajor = allMajors.find(am => am.includes(m)) || m; break; } }
    }
    hideLoading();
    const meta = await showAssessmentImportMeta(students, guessedMajor);
    if (!meta) return;
    const major = meta.major || '';
    const grade = meta.grade || '';
    const year = meta.year;
    showLoading('正在解析综测Excel...');

    // 学号/姓名双索引（学号标准化）
    const bySid = {}, byName = {};
    students.forEach(s => {
      const sid = normalizeStudentId(s.studentId);
      if (sid) bySid[sid] = s;
      const nm = String(s.name || '').trim();
      if (nm) byName[nm] = s;
    });
    // 已存在记录索引：学生 + 学年 + 专业
    const existing = await dbGetAll('assessments');
    const existByKey = {};
    existing.forEach(a => {
      if (a && a.studentId) existByKey[String(a.studentId) + '__' + (a.academicYear || '') + '__' + (a.major || '')] = a;
    });

    const toAdd = [], toUpdate = [];
    let unmatched = 0, invalid = 0;
    const unmatchedSamples = [];
    for (const row of data) {
      const sid = sidCol ? normalizeStudentId(row[sidCol]) : '';
      const nm = nameCol ? String(row[nameCol] || '').trim() : '';
      const student = (sid && bySid[sid]) || (nm && byName[nm]) || null;
      if (!student) {
        unmatched++;
        if (unmatchedSamples.length < 5) unmatchedSamples.push(sid || nm || '未知');
        continue;
      }
      const totalScore = parseFloat(String(row[scoreCol] ?? '').replace(/[^\d.-]/g, ''));
      const rank = rankCol ? parseInt(String(row[rankCol] ?? '').replace(/[^\d]/g, ''), 10) : null;
      if (isNaN(totalScore) && (rank == null || isNaN(rank))) { invalid++; continue; }

      const key = String(student.id) + '__' + year + '__' + major;
      const rec = {
        studentId: String(student.id),
        academicYear: year,
        grade,
        major,
        totalScore: isNaN(totalScore) ? null : totalScore,
        overallRank: (rank != null && !isNaN(rank)) ? rank : null,
        className: student.className || '',
        updatedAt: Date.now()
      };
      if (existByKey[key]) { rec.id = existByKey[key].id; rec.createdAt = existByKey[key].createdAt || Date.now(); toUpdate.push(rec); }
      else { rec.createdAt = Date.now(); toAdd.push(rec); }
    }

    // 批量写入（单事务）
    for (const rec of toUpdate) await dbPut('assessments', rec);
    if (toAdd.length) await dbAddBatch('assessments', toAdd);

    hideLoading();
    const headInfo = `学号=${sidCol || '无'}, 姓名=${nameCol || '无'}, 排名=${rankCol || '无'}, 综测总分=${scoreCol || '无'}`;
    console.log('[综测导入]', headInfo, '专业=' + major, '学年=' + year, '行数=' + data.length, '未匹配样例=', unmatchedSamples);
    let msg = `导入完成（${grade ? grade + ' · ' : ''}${year}${major ? ' · ' + major : ''}）：新增 ${toAdd.length} 条，更新 ${toUpdate.length} 条`;
    if (unmatched > 0) {
      msg += `，${unmatched} 人未匹配（${unmatchedSamples.join('、')}等）`;
      if (unmatched === data.length) msg += '。请先在「学生管理」导入学生名单，再导入综测排名。';
    }
    if (invalid > 0) msg += `，${invalid} 行因分数/排名为空跳过`;
    showToast(msg, unmatched === data.length ? 'error' : (unmatched > 0 ? 'warning' : 'success'));
    state.assessments = await dbGetAll('assessments');
    navigateTo('assessment');
  } catch (err) {
    hideLoading();
    console.error(err);
    showToast('导入失败：' + err.message, 'error');
  }
}

async function exportAssessmentRanking() {
  const years = [...new Set(state.assessments.map(a => a.academicYear))].sort().reverse();
  if (years.length === 0) { showToast('暂无综测数据', 'error'); return; }

  let allData = [];
  const studentMap = {};
  state.students.forEach(s => { studentMap[s.id] = s; });

  for (const year of years) {
    const yearAssess = state.assessments.filter(a => a.academicYear === year);
    const majorsInYear = [...new Set(yearAssess.map(a => a.major).filter(Boolean))];
    for (const major of (majorsInYear.length ? majorsInYear : [''])) {
      const group = yearAssess.filter(a => (a.major || '') === major);
      let ranked = group.map(a => {
        const student = studentMap[a.studentId];
        if (!student) return null;
        return { student, score: a.totalScore, rank: a.overallRank };
      }).filter(Boolean);
      const hasRank = ranked.some(r => r.rank != null);
      ranked.sort((a,b) => hasRank
        ? ((a.rank != null ? a.rank : 9999) - (b.rank != null ? b.rank : 9999)) || ((b.score||0)-(a.score||0))
        : (b.score||0)-(a.score||0));

      ranked.forEach((r, i) => {
        allData.push({
          '学年': year, '专业': major || '', '排名': r.rank != null ? r.rank : (i+1),
          '学号': r.student.studentId, '姓名': r.student.name,
          '班级': r.student.className||'', '综测总分': r.score?.toFixed(2)||''
        });
      });
      allData.push({ '学年': '', '专业': '', '排名': '', '学号': '', '姓名': '', '班级': '', '综测总分': '' });
    }
  }
  exportToExcel(allData, `综测排名_${formatDate(new Date())}.xlsx`, '综测排名');
  showToast('已导出', 'success');
}

// ========== 获奖情况模块 ==========
const AWARD_LEVELS = ['国家级', '省部级', '校级', '院级'];
const AWARD_TYPES = ['个人', '集体'];

// 「没填 / 无」都表示没有获奖：统一判定，用于导入过滤与历史占位记录清理
const NO_AWARD_VALUES = new Set(['无','没有','暂无','无获奖','无奖项','未获奖','未获得','未获','无获奖情况','无相关获奖','否','空','不适用','未填写','未填','无记录','无此项','待补充','待填','none','na','n/a','null','0']);
function isNoAward(v) {
  let s = String(v == null ? '' : v).replace(/[\s\u3000]/g, '').toLowerCase();
  // 去掉包裹括号与首尾标点（兼容「无。」「无/」「（无）」「/」等写法）
  s = s.replace(/^[（(【\[]+/, '').replace(/[)）】\]]+$/, '')
       .replace(/^[。．,，、；;：:！!?？·\-—－/／\\.]+/, '')
       .replace(/[。．,，、；;：:！!?？·\-—－/／\\.]+$/, '');
  if (!s) return true;
  return NO_AWARD_VALUES.has(s);
}
// 是否为一条真实有效的获奖记录（空级别不误杀，仅明确写「无」才排除）
function isRealAward(a) {
  if (!a) return false;
  if (isNoAward(a.awardName)) return false;
  const lv = String(a.awardLevel == null ? '' : a.awardLevel).trim();
  if (lv && isNoAward(lv)) return false;
  return true;
}
// 统一过滤：所有读取/统计/展示/导出入口都走这里
function cleanAwards(list) { return (list || []).filter(isRealAward); }

// ---------- 获奖时间提取（兼容日期写在奖项名里、多种分隔符/全角数字/年月日/区间）----------
// 归一化为 YYYY-MM（有月）或 YYYY（仅年份），并从奖项名称中剥离日期片段
function extractAwardDateFromText(text) {
  const raw = String(text == null ? '' : text)
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)) // 全角数字→半角
    .replace(/[／]/g, '/').replace(/[．]/g, '.');
  // 优先匹配「年…月…日」「年…月」「YYYY-MM-DD」「YYYY.M」「YYYY/M」；仅年份兜底
  // 用捕获组拿到年、月，并定位 date 起止，便于从奖项名里剥离
  const re = /(\d{4})\s*(?:年\s*(\d{1,2})\s*月(?:\s*\d{1,2}\s*日?)?|[-./]\s*(\d{1,2})(?:\s*[-./]\s*\d{1,2})?|年)/;
  const m = raw.match(re);
  if (!m) return { date: '', text: String(text == null ? '' : text).trim(), hit: false };
  const yyyy = m[1];
  const mm = m[2] || m[3] || '';
  const month = mm ? String(Number(mm)).padStart(2, '0') : '';
  // 防止把「2022级」「2023届」这类并非时间的表达误判为年份
  const after = raw.slice(m.index + m[0].length);
  if (!mm && /^\s*[级届班]/i.test(after)) return { date: '', text: String(text == null ? '' : text).trim(), hit: false };
  const date = yyyy + (month ? '-' + month : '');
  const textOut = (raw.slice(0, m.index) + ' ' + raw.slice(m.index + m[0].length))
    .replace(/[\s\u3000]+/g, ' ')
    .replace(/[（(]\s*[）)]/g, '')                         // 剥离日期后产生的空括号
    .replace(/^[（(\[【]?\s*[\s:：，,、\-—－·.]+/, '')
    .replace(/[\s:：，,、\-—－·.；;]+$/, '')
    .replace(/[\(（\[\【]\s*$/, '')                        // 尾部孤立左括号
    .replace(/^\s*[\)）\]\】]/, '')                        // 开头孤立右括号
    .trim();
  return { date, text: textOut, hit: true };
}
// 批量修复已入库记录里「日期残留在奖项名称中」的历史脏数据（幂等，无需重新导入 Excel）
function repairAwardDates(list) {
  let fixed = 0;
  for (const a of (list || [])) {
    if (!a || !a.awardName) continue;
    const hasDate = /(\d{4})\s*(?:年|[-./]\s*\d{1,2})/.test(String(a.awardName));
    if (!hasDate) continue;
    const r = extractAwardDateFromText(a.awardName);
    if (!r.hit) continue;
    const newName = r.text;
    if (!newName || isNoAward(newName)) continue; // 剥离日期后无有效奖项名，保守不动
    if (!String(a.awardDate || '').trim()) {
      a.awardDate = r.date;
      a.awardName = newName;
      a._dateRepaired = true;
      fixed++;
    } else if (newName !== String(a.awardName).trim()) {
      // 已有日期但奖项名里还残留重复日期片段，仅清理名称
      a.awardName = newName;
      a._dateRepaired = true;
      fixed++;
    }
  }
  return fixed;
}

// ---------- 集体奖去重（统计总览用，避免同一集体奖被成员各自填报导致重复计数）----------
// 归一化奖项名：去空白/标点/全半角差异，用于判断「是否同一个集体奖」
function normGroupAwardKey(name) {
  return String(name == null ? '' : name)
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[\s\u3000]/g, '')
    .replace(/[（）()【】\[\]"'""''《》<>·・\-—－~～:：,，、.。;；/／\\]/g, '')
    .toLowerCase();
}
// 取奖项时间归属的年份（用于「年份不同视为多个奖项」）
function awardYearKey(a) {
  const d = String((a && a.awardDate) || '').match(/(20\d{2}|19\d{2})/);
  if (d) return d[1];
  const y = String((a && a.academicYear) || '').match(/(20\d{2}|19\d{2})/);
  return y ? y[1] : '';
}
// 集体奖按「归一化奖项名称 + 年份」分组，每组在统计中只算 1 项；个人奖逐条保留
// 返回 { list, groupDupCount, groupKeys }：list 为去重后的统计口径数组，groupDupCount 为被合并掉的重复条数
function dedupeGroupAwards(list) {
  const seen = new Set();
  const out = [];
  let dupCount = 0;
  for (const a of (list || [])) {
    if (a.awardType !== '集体') { out.push(a); continue; } // 个人奖不去重
    const key = normGroupAwardKey(a.awardName) + '|' + awardYearKey(a);
    if (seen.has(key)) { dupCount++; continue; }
    seen.add(key);
    out.push(a);
  }
  return { list: out, groupDupCount: dupCount, groupKeyCount: seen.size };
}

// 识别旧版导入 bug 产生的残缺记录：开头年份被误当序号删掉，名称残留「年X月…」且无获奖时间
// 这类记录年份已丢失，无法原地补全，需重新导入原始 Excel（导入时会自动清除这些残缺条目）
function isBrokenAwardRecord(a) {
  if (!a || !a.awardName) return false;
  const name = String(a.awardName).trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  const date = String(a.awardDate || '').trim();
  return !date && /^\s*年\s*\d{1,2}\s*月/.test(name);
}
function findBrokenAwards(list) { return (list || []).filter(isBrokenAwardRecord); }

// 读取获奖库并顺带清理历史占位记录（导入早期版本生成的「无」记录）+ 修复残留日期
async function loadAwards() {
  const all = await dbGetAll('awards');
  let needSave = false;
  for (const a of all) {
    if (!isRealAward(a) && a && a.id != null) { await dbDelete('awards', a.id); needSave = true; }
  }
  const valid = cleanAwards(all);
  // 修复「日期混在奖项名称里」的历史记录并写回数据库（幂等）
  const repaired = repairAwardDates(valid);
  if (repaired > 0) {
    for (const a of valid) if (a._dateRepaired) { await dbPut('awards', a); delete a._dateRepaired; }
  }
  state.brokenAwardCount = findBrokenAwards(valid).length;
  return valid;
}

// 一键清除残缺记录（老师确认后执行，配合重新导入原始 Excel）
async function cleanBrokenAwards() {
  const broken = findBrokenAwards(await dbGetAll('awards'));
  if (broken.length === 0) { showToast('未检测到残缺记录', 'info'); return; }
  if (!confirm(`检测到 ${broken.length} 条旧版残缺获奖记录（如「年5月 获…」，年份在导入时被误删）。\n清除后请重新导入原始获奖 Excel 以恢复正确时间与名称。确定清除吗？`)) return;
  for (const a of broken) await dbDelete('awards', a.id);
  state.awards = await loadAwards();
  renderAwardStats();
  showToast(`已清除 ${broken.length} 条残缺记录，请重新导入原始 Excel`, 'success');
}

// 获奖统计口径：全员 / 本科 / 硕博（硕士+博士）
// 获奖记录本身不含学历，按 studentId（姓名兜底）关联学生库的 gradeLevel，复用 normalizeCareerLevel 归一
const AWARD_SCOPES = ['', '本科', '硕博'];
function buildAwardStudentMap() {
  const byId = {}, byName = {};
  (state.students || []).forEach(s => {
    if (s.id != null) byId[String(s.id)] = s;
    const nm = String(s.name || '').trim();
    if (nm && !byName[nm]) byName[nm] = s;
  });
  return { byId, byName };
}
function getAwardStudentLevel(a, map) {
  const s = (a.studentId && map.byId[String(a.studentId)]) ||
            (a.studentName && map.byName[String(a.studentName).trim()]) || null;
  return s ? normalizeCareerLevel(s.gradeLevel) : '';
}
function filterAwardsByScope(awards, scope, map) {
  const list = cleanAwards(awards);
  if (!scope) return list;
  const m = map || buildAwardStudentMap();
  return list.filter(a => {
    const lv = getAwardStudentLevel(a, m);
    return scope === '本科' ? lv === '本科' : (lv === '硕士' || lv === '博士');
  });
}
function awardScopeLabel(scope) {
  return scope === '本科' ? '本科' : scope === '硕博' ? '硕博（硕士+博士）' : '全员';
}
// 单口径的等级计数 + 人次/人数汇总（用于三口径总览表）
// winnerSource 用于计算「获奖学生」人数（始终按原始记录，去重集体奖不减少实际获奖人数）
function awardLevelSummary(list, winnerSource) {
  const c = {};
  AWARD_LEVELS.forEach(l => { c[l] = 0; });
  list.forEach(a => { if (c[a.awardLevel] != null) c[a.awardLevel]++; });
  const ws = winnerSource || list;
  return { ...c, total: list.length, winners: new Set(ws.map(a => a.studentId).filter(Boolean)).size };
}
// 统计总览是否启用「集体奖去重」（默认开启，避免汇报数据水分；可切换对比原始填报人次）
function isAwardDedupeOn() { return state.awardDedupeGroup !== false; }
function toggleAwardDedupe() {
  state.awardDedupeGroup = !isAwardDedupeOn();
  renderAwardStats();
}

// 按当前口径清空获奖数据（全员=全部 / 本科=本科生记录 / 硕博=硕博生记录）
// 获奖记录本身不带学历，用 studentId 关联学生库判断，与 filterAwardsByScope 口径完全一致
async function clearAwardsByScope(scope, btn) {
  const label = awardScopeLabel(scope || '');
  const all = await dbGetAll('awards');
  const map = buildAwardStudentMap();
  const target = filterAwardsByScope(all, scope || '', map);
  if (target.length === 0) { showToast(`「${label}」口径下暂无获奖数据可清空`, 'info'); return; }
  const canBackup = cleanAwards(all).length > 0;
  const tip = `确认清空「${label}」口径下的全部 ${target.length} 条获奖记录吗？\n\n` +
    `• 此操作会同步删除云端数据，且不可撤销；\n` +
    `• 建议先点「📤 导出」导出一份备份；\n` +
    (scope ? `• 仅清除${label}学生的记录，其他口径不受影响。\n\n` : `• 将清空全部获奖记录。\n\n`) +
    `确定继续吗？`;
  if (!confirm(tip)) return;
  if (!scope) {
    await dbClear('awards');
  } else {
    for (const a of target) await dbDelete('awards', a.id);
  }
  state.awards = await loadAwards();
  await refreshAwardViews();
  showToast(`已清空「${label}」${target.length} 条获奖记录`, 'success');
}

// ---------- 疑似重复奖项检测（同一奖项因换行拆条 / 名称详略不同被存成多条）----------
// 按「同一学生 + 同级别 + 同类型」分组，按名称归一化的「相同或真子串」判定，
// 且两条都有年份时必须同年才合并（无日期的半截条可归入带日期的完整条）。
// 互不包含的独立奖项（如「一等奖学金」与「三好学生」）绝不合并，避免误并真实不同奖项。
function findSuspectedDuplicateAwards(list) {
  const clean = cleanAwards(list);
  const groups = new Map();
  clean.forEach(a => {
    const stu = a.studentId ? 'id:' + a.studentId : 'nm:' + String(a.studentName || '').trim();
    const key = [stu, a.awardLevel, a.awardType].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  });
  const dupGroups = [];
  for (const [key, arr] of groups) {
    if (arr.length < 2) continue;
    // 名称长的优先作为保留条，其次日期信息更全的
    arr.sort((x, y) =>
      (normGroupAwardKey(y.awardName).length - normGroupAwardKey(x.awardName).length) ||
      (String(y.awardDate || '').length - String(x.awardDate || '').length)
    );
    const clusters = [];
    for (const a of arr) {
      const na = normGroupAwardKey(a.awardName);
      if (!na) continue;
      const ya = awardYearKey(a);
      let placed = false;
      for (const c of clusters) {
        const nk = normGroupAwardKey(c.keep.awardName);
        const yk = awardYearKey(c.keep);
        // 年份冲突（两者都有年份且不同）则绝不合并
        if (ya && yk && ya !== yk) continue;
        // 完全相同，或 a 是保留条的真子串（换行拆出的半截 / 详略版本）
        if (nk === na || (na.length >= 2 && nk.includes(na))) {
          c.remove.push(a);
          placed = true;
          break;
        }
      }
      if (!placed) clusters.push({ keep: a, remove: [] });
    }
    for (const c of clusters) if (c.remove.length) dupGroups.push({ ...c, key });
  }
  return dupGroups;
}

// 打开疑似重复核对弹窗：列清单供老师勾选，确认后一键合并
function openAwardDuplicateReview() {
  const groups = findSuspectedDuplicateAwards(state.awards);
  if (groups.length === 0) { showToast('未检测到疑似重复奖项', 'info'); return; }
  const totalRemove = groups.reduce((n, g) => n + g.remove.length, 0);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lvTag = { '国家级': 'tag-red', '省部级': 'tag-orange', '校级': 'tag-blue', '院级': 'tag-green' };
  const rows = groups.map((g, i) => {
    const k = g.keep;
    const rmList = g.remove.map(r => `${esc(r.awardName || '-')}${r.awardDate ? '（' + esc(r.awardDate) + '）' : ''}`).join('、');
    return `
      <tr>
        <td style="text-align:center"><input type="checkbox" class="dupChk" data-g="${i}" checked></td>
        <td>${esc(k.studentName || '-')}</td>
        <td><span class="tag ${lvTag[k.awardLevel] || 'tag-blue'}">${esc(k.awardLevel || '-')}</span></td>
        <td>${esc(k.awardType || '-')}</td>
        <td style="color:var(--text-title);font-weight:600">${esc(k.awardName || '-')}${k.awardDate ? '（' + esc(k.awardDate) + '）' : ''}</td>
        <td style="color:#C53030">${rmList}</td>
      </tr>`;
  }).join('');
  showModal('🔍 疑似重复奖项核对', `
    <div style="font-size:13px;color:var(--text-muted);line-height:1.7;margin-bottom:12px">
      在<strong>同一学生 + 同级别 + 同类型 + 同年份</strong>内，检测到 <strong style="color:var(--text-title)">${groups.length}</strong> 组疑似重复，可合并 <strong style="color:#E53E3E">${totalRemove}</strong> 条（多为表格换行拆出的半截奖项）。<br>
      合并将保留「名称最完整」的一条，删除其余；若保留条缺日期而待删条有日期，会自动补上。互不包含的独立奖项不会出现在清单中。<br>
      <strong>合并前建议先点「📤 导出」备份</strong>；可取消勾选不想合并的组。
    </div>
    <div class="table-wrapper" style="max-height:420px;overflow:auto">
      <table class="data-table">
        <thead><tr><th style="width:34px">选</th><th>姓名</th><th>级别</th><th>类型</th><th>保留（完整奖项）</th><th>将合并掉</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `, `
    <button class="btn btn-outline" onclick="toggleAllDupChk(true)">全选</button>
    <button class="btn btn-outline" onclick="toggleAllDupChk(false)">全不选</button>
    <button class="btn btn-outline" onclick="closeModal()">取消</button>
    <button class="btn btn-primary" onclick="applyAwardDuplicateMerge()">一键合并所选</button>
  `);
  _pendingDupGroups = groups;
}
let _pendingDupGroups = null;
function toggleAllDupChk(checked) {
  document.querySelectorAll('.dupChk').forEach(c => { c.checked = checked; });
}
async function applyAwardDuplicateMerge() {
  const groups = _pendingDupGroups || [];
  const picked = [...document.querySelectorAll('.dupChk')].filter(c => c.checked).map(c => Number(c.dataset.g));
  if (picked.length === 0) { showToast('未勾选任何组', 'info'); return; }
  let merged = 0;
  for (const i of picked) {
    const g = groups[i];
    if (!g) continue;
    const keep = { ...g.keep };
    // 保留条缺日期时，从待删条补一个日期
    if (!String(keep.awardDate || '').trim()) {
      const withDate = g.remove.find(r => String(r.awardDate || '').trim());
      if (withDate) keep.awardDate = withDate.awardDate;
    }
    await dbPut('awards', keep);
    for (const r of g.remove) { await dbDelete('awards', r.id); merged++; }
  }
  _pendingDupGroups = null;
  closeModal();
  state.awards = await loadAwards();
  await refreshAwardViews();
  showToast(`已合并 ${picked.length} 组，清理 ${merged} 条重复记录`, 'success');
}

// 触发获奖 Excel 导入（复用全局 fileInput）
function triggerAwardImport() {
  state.fileImportCallback = handleAwardImport;
  document.getElementById('fileInput').click();
}

// 获奖导入拖拽
function handleAwardDragOver(event) {
  event.preventDefault(); event.stopPropagation();
  event.currentTarget.classList.add('drag-over');
}
function handleAwardDragLeave(event) {
  event.preventDefault(); event.stopPropagation();
  event.currentTarget.classList.remove('drag-over');
}
function handleAwardDrop(event) {
  event.preventDefault(); event.stopPropagation();
  event.currentTarget.classList.remove('drag-over');
  const file = event.dataTransfer.files[0];
  if (!file) return;
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) { showToast('请拖入 Excel 文件（.xlsx/.xls/.csv）', 'error'); return; }
  handleAwardImport(file);
}

// 解析获奖单元格里的多行文本，如：
// "1.2022年12月：\"你最珍贵\"公益奖先进个人\n2.2023年6月：一等奖学金"
function parseAwardCellText(text) {
  // 「没填」或整格写「无」都表示没有获奖，不生成任何记录
  if (isNoAward(text)) return [];
  const raw = String(text).replace(/\r/g, '\n');
  // 按换行或「序号.」拆分成多条
  const parts = raw.split(/\n+/).map(s => s.trim()).filter(Boolean);
  const results = [];
  for (let p of parts) {
    if (isNoAward(p)) continue;
    // 去掉开头序号（1. / 1、/ (1) / ① 等）；仅限 1~2 位序号或带括号/明确分隔符，
    // 绝不能把开头的四位年份（如「2023年5月」）当成序号删掉，否则日期丢失、名称残留「年5月 获…」
    p = p.replace(/^\s*(?:[(（]\s*\d{1,2}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮]|\d{1,2}\s*[.．、)）])\s*/, '').trim();
    if (isNoAward(p)) continue;
    // 提取日期（兼容日期在前/在后、年月日/多种分隔符/全角数字/仅年份）
    const ext = extractAwardDateFromText(p);
    const date = ext.date;
    let name = ext.text.replace(/[；;]+$/, '').trim();
    if (isNoAward(name)) continue;   // 去掉日期后只剩「无」，视为没有
    if (!name) name = p;
    results.push({ awardName: name, awardDate: date });
  }
  return results;
}

// 归一化获奖级别/类型（模糊匹配）
function normAwardLevel(v) {
  const s = String(v || '').replace(/\s/g, '');
  if (/国家|国级/.test(s)) return '国家级';
  if (/省|部/.test(s)) return '省部级';
  if (/校/.test(s)) return '校级';
  if (/院/.test(s)) return '院级';
  return s || '其他';
}
function normAwardType(v) {
  const s = String(v || '').replace(/\s/g, '');
  if (/集体|团体|团队/.test(s)) return '集体';
  if (/个人/.test(s)) return '个人';
  return s || '个人';
}

// 获奖 Excel 导入主函数：自动识别「明细表」与「矩阵表」两种格式
async function handleAwardImport(file) {
  try {
    // 每次导入均视为多学年的综合结果，无需选择学年；学年归属由各条「获奖时间」推导
    showLoading('正在解析获奖Excel...');

    const students = await dbGetAll('students');
    const bySid = {}, byName = {};
    students.forEach(s => {
      const sid = normalizeStudentId(s.studentId);
      if (sid) bySid[sid] = s;
      const nm = String(s.name || '').trim();
      if (nm) byName[nm] = s;
    });

    // 先尝试按「原始二维数组」读取，检测是否为矩阵表
    const rawRows = await readExcelRaw(file);
    const isMatrix = rawRows.some(r => Array.isArray(r) && r.some(c => /个人获奖情况|集体获奖情况/.test(String(c || ''))));

    let records = [];
    let format = '';
    if (isMatrix) {
      format = '矩阵表';
      records = parseAwardMatrix(rawRows, students, bySid, byName);
    } else {
      format = '明细表';
      // 明细表：一行一个奖项，用 readExcelFile 自动表头检测
      const data = await readExcelFile(file);
      records = parseAwardDetail(data, students, bySid, byName);
    }

    if (records.length === 0) {
      hideLoading();
      showToast('未能解析出获奖记录。请确认表格格式：明细表需含「姓名/奖项名称/获奖等级」列；矩阵表需含「个人获奖情况/集体获奖情况」表头', 'error');
      return;
    }

    // 批量写入
    if (state.awards == null) state.awards = await loadAwards();
    // 重导时自动清除旧版「年份被误删」的残缺记录，避免与新解析结果重复
    const existListRaw = await dbGetAll('awards');
    const brokenOld = findBrokenAwards(existListRaw);
    for (const b of brokenOld) await dbDelete('awards', b.id);
    const toAdd = [], toUpdate = [];
    const existList = await dbGetAll('awards');
    const existByKey = {};
    existList.forEach(a => {
      const k = [a.studentId || a.studentName || '', a.awardLevel, a.awardType, a.awardName, a.awardDate].join('|');
      existByKey[k] = a;
    });
    for (const rec of records) {
      const k = [rec.studentId || rec.studentName || '', rec.awardLevel, rec.awardType, rec.awardName, rec.awardDate].join('|');
      if (existByKey[k]) { rec.id = existByKey[k].id; rec.createdAt = existByKey[k].createdAt || Date.now(); toUpdate.push(rec); }
      else { rec.createdAt = Date.now(); toAdd.push(rec); }
    }
    for (const rec of toUpdate) await dbPut('awards', rec);
    if (toAdd.length) await dbAddBatch('awards', toAdd);

    const matched = records.filter(r => r.studentId).length;
    const unmatched = records.length - matched;
    hideLoading();
    let msg = `导入完成（${format} · 多学年综合）：新增 ${toAdd.length} 条，更新 ${toUpdate.length} 条，共解析 ${records.length} 条获奖`;
    if (brokenOld.length) msg += `，已自动清除 ${brokenOld.length} 条旧版残缺记录`;
    if (unmatched > 0) msg += `，其中 ${unmatched} 条未匹配到学生（已保留姓名，可在明细中查看）`;
    showToast(msg, unmatched === records.length ? 'warning' : 'success');
    state.awards = await loadAwards();
    navigateTo('awards');
  } catch (err) {
    hideLoading();
    console.error(err);
    showToast('导入失败：' + err.message, 'error');
  }
}

// 解析「矩阵表」：专业/姓名/学号 + 个人获奖(院/校/省/国) + 集体获奖(院/校/省/国)
function parseAwardMatrix(rawRows, students, bySid, byName) {
  const records = [];
  if (!rawRows || rawRows.length < 3) return records;
  // 找到含「姓名」「学号」的表头行（通常第2行，0-based=1）
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rawRows.length, 8); i++) {
    const row = rawRows[i] || [];
    if (row.some(c => /^姓名$/.test(String(c || '').trim())) && row.some(c => /学号/.test(String(c || '')))) { headerIdx = i; break; }
  }
  if (headerIdx < 0) return records;
  const hRow = rawRows[headerIdx] || [];
  const subRow = rawRows[headerIdx + 1] || [];
  const idxOf = (re) => hRow.findIndex(c => re.test(String(c || '')));
  const colMajor = idxOf(/^专业$/);
  const colName = idxOf(/^姓名$/);
  const colSid = idxOf(/学号|考号/);
  // 找到「个人获奖情况」「集体获奖情况」起始列
  const colPersonal = idxOf(/个人获奖/);
  const colGroup = idxOf(/集体获奖/);
  // 子表头：院级/校级/省部级/国家级 所在列（从 subRow 找，或按固定4列推算）
  const levelAt = (startCol) => {
    const map = {};
    if (startCol < 0) return map;
    for (let c = startCol; c < startCol + 4 && c < subRow.length; c++) {
      const lv = normAwardLevel(subRow[c]);
      if (AWARD_LEVELS.includes(lv)) map[lv] = c;
    }
    // 若子表头没识别到，退回固定顺序 [院,校,省,国]
    if (Object.keys(map).length === 0) { map['院级'] = startCol; map['校级'] = startCol + 1; map['省部级'] = startCol + 2; map['国家级'] = startCol + 3; }
    return map;
  };
  const personalLv = levelAt(colPersonal);
  const groupLv = levelAt(colGroup);

  for (let r = headerIdx + 2; r < rawRows.length; r++) {
    const row = rawRows[r] || [];
    const rawName = String(row[colName] ?? '').trim();
    const rawSid = normalizeStudentId(row[colSid]);
    const rawMajor = String(row[colMajor] ?? '').trim();
    // 跳过空行、示例行、表头重复行
    if (!rawName && !rawSid) continue;
    if (/某某|XXXX|示例|姓名/.test(rawName)) continue;
    const student = (rawSid && bySid[rawSid]) || (rawName && byName[rawName]) || null;
    const base = {
      studentId: student ? String(student.id) : '',
      studentName: rawName || (student ? student.name : ''),
      major: rawMajor || (student ? student.major || '' : ''),
      className: student ? student.className || '' : '',
      updatedAt: Date.now()
    };
    // 个人获奖的四个级别列
    Object.entries(personalLv).forEach(([lv, c]) => {
      parseAwardCellText(row[c]).forEach(item => {
        records.push({ ...base, awardLevel: lv, awardType: '个人', awardName: item.awardName, awardDate: item.awardDate, remark: '', source: 'matrix' });
      });
    });
    // 集体获奖的四个级别列
    Object.entries(groupLv).forEach(([lv, c]) => {
      parseAwardCellText(row[c]).forEach(item => {
        records.push({ ...base, awardLevel: lv, awardType: '集体', awardName: item.awardName, awardDate: item.awardDate, remark: '', source: 'matrix' });
      });
    });
  }
  return records;
}

// 解析「明细表」：在线收集表导出的一行一奖项格式
function parseAwardDetail(data, students, bySid, byName) {
  const records = [];
  if (!data || data.length === 0) return records;
  const keys = Object.keys(data[0] || {});
  const colOf = (candidates) => {
    for (const c of candidates) {
      const hit = keys.find(k => cleanColumnName(k) === cleanColumnName(c));
      if (hit) return hit;
      const fuzzy = keys.find(k => cleanColumnName(k).includes(cleanColumnName(c)));
      if (fuzzy) return fuzzy;
    }
    return null;
  };
  const colSid = colOf(['学号', '考号', '学籍号']);
  const colName = colOf(['姓名', '学生姓名']);
  const colLevel = colOf(['获奖等级', '获奖级别', '级别', '等级']);
  const colType = colOf(['获奖类型', '类型']);
  const colAward = colOf(['奖项名称', '奖项', '获奖名称', '获奖项目']);
  const colDate = colOf(['获奖时间', '获奖日期', '时间']);
  const colMajor = colOf(['专业', '专业名称']);
  const colRemark = colOf(['备注', '说明']);
  if (!colAward && !colLevel) return records;
  for (const row of data) {
    const rawSid = colSid ? normalizeStudentId(row[colSid]) : '';
    const rawName = colName ? String(row[colName] || '').trim() : '';
    const student = (rawSid && bySid[rawSid]) || (rawName && byName[rawName]) || null;
    const awardName = colAward ? String(row[colAward] || '').trim() : '';
    const awardLevel = normAwardLevel(colLevel ? row[colLevel] : '');
    const awardType = normAwardType(colType ? row[colType] : '');
    // 奖项名称留空/写「无」，或级别写「无」，都表示没有获奖
    if (isNoAward(awardName) || isNoAward(awardLevel)) continue;
    // 获奖时间归一化：2025-10 / 2025年10月 / 2025.10.1 等统一为 YYYY-MM，并从奖项名里剥离残留日期
    let awardDate = colDate ? String(row[colDate] || '').trim() : '';
    if (awardDate) {
      const ext = extractAwardDateFromText(awardDate);
      if (ext.hit) awardDate = ext.date;
    } else {
      // 明细表没有独立时间列时，尝试从奖项名称里提取日期
      const ext = extractAwardDateFromText(awardName);
      if (ext.hit && ext.text && !isNoAward(ext.text)) { awardDate = ext.date; awardName = ext.text; }
    }
    records.push({
      studentId: student ? String(student.id) : '',
      studentName: rawName || (student ? student.name : ''),
      major: (colMajor ? String(row[colMajor] || '').trim() : '') || (student ? student.major || '' : ''),
      className: student ? student.className || '' : '',
      awardLevel, awardType, awardName, awardDate,
      remark: colRemark ? String(row[colRemark] || '').trim() : '',
      source: 'detail', updatedAt: Date.now()
    });
  }
  return records;
}

// 手动添加获奖记录
function openAwardManualAdd() {
  const majors = [...new Set((state.students || []).map(s => s.major).filter(Boolean))].sort();
  showModal('手动添加获奖', `
    <div class="input-group" style="margin-bottom:12px"><label class="input-label">姓名 *</label><input type="text" class="input" id="m_awardName" list="m_studentOpts" placeholder="输入姓名（学生库中匹配）" style="width:100%"><datalist id="m_studentOpts">${(state.students || []).map(s => `<option value="${s.name}"></option>`).join('')}</datalist></div>
    <div class="input-group" style="margin-bottom:12px"><label class="input-label">专业</label><input type="text" class="input" id="m_major" list="m_majorOpts" style="width:100%"><datalist id="m_majorOpts">${majors.map(m => `<option value="${m}"></option>`).join('')}</datalist></div>
    <div style="display:flex;gap:12px;margin-bottom:12px">
      <div class="input-group" style="flex:1"><label class="input-label">获奖级别</label><select class="select" id="m_level" style="width:100%">${AWARD_LEVELS.map(l => `<option value="${l}">${l}</option>`).join('')}</select></div>
      <div class="input-group" style="flex:1"><label class="input-label">类型</label><select class="select" id="m_type" style="width:100%">${AWARD_TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}</select></div>
    </div>
    <div class="input-group" style="margin-bottom:12px"><label class="input-label">奖项名称 *</label><input type="text" class="input" id="m_title" placeholder="如：一等奖学金" style="width:100%"></div>
    <div class="input-group" style="margin-bottom:12px"><label class="input-label">获奖时间</label><input type="text" class="input" id="m_date" placeholder="如：2025-10" style="width:100%"></div>
  `, `<button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="saveAwardManual()">保存</button>`);
}

async function saveAwardManual() {
  const name = document.getElementById('m_awardName')?.value.trim() || '';
  const title = document.getElementById('m_title')?.value.trim() || '';
  if (!name || isNoAward(title)) { showToast('请填写姓名和奖项名称（「无」或留空不算获奖）', 'error'); return; }
  const student = (state.students || []).find(s => s.name === name);
  const rec = {
    studentId: student ? String(student.id) : '',
    studentName: name,
    major: document.getElementById('m_major')?.value.trim() || (student ? student.major || '' : ''),
    className: student ? student.className || '' : '',
    awardLevel: document.getElementById('m_level')?.value || '校级',
    awardType: document.getElementById('m_type')?.value || '个人',
    awardName: title,
    awardDate: document.getElementById('m_date')?.value.trim() || '',
    remark: '', source: 'manual', createdAt: Date.now(), updatedAt: Date.now()
  };
  await dbAdd('awards', rec);
  state.awards = await loadAwards();
  closeModal();
  renderAwardStats();
  showToast('已添加', 'success');
}

async function exportAwards() {
  const awards = cleanAwards(state.awards);
  if (awards.length === 0) { showToast('暂无获奖数据', 'error'); return; }
  const map = buildAwardStudentMap();
  const byId = {};
  (state.students || []).forEach(s => { if (s.id != null) byId[String(s.id)] = s; });
  exportToExcel(awards.map(a => ({
    '姓名': a.studentName || '',
    '学号': byId[String(a.studentId)]?.studentId || '',
    '学历层次': getAwardStudentLevel(a, map) || '—',
    '专业': a.major || '', '班级': a.className || '', '获奖级别': a.awardLevel || '', '获奖类型': a.awardType || '',
    '奖项名称': a.awardName || '', '获奖时间': a.awardDate || '', '备注': a.remark || ''
  })), `学生获奖情况_${formatDate(new Date())}.xlsx`, '获奖情况');
  showToast('已导出', 'success');
}

MODULE_RENDERERS.awards = async function(container) {
  state.awards = await loadAwards();
  state.students = await dbGetAll('students');
  if (!AWARD_SCOPES.includes(state.awardScope)) state.awardScope = ''; // 空=全员（残留旧值自动重置）
  const total = cleanAwards(state.awards).length;
  const winnerCount = new Set(cleanAwards(state.awards).map(a => a.studentId).filter(Boolean)).size;
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">🏅 学生获奖情况</div>
          <div class="card-subtitle">${total} 条获奖记录 · ${winnerCount} 名学生获奖 · 支持全员 / 本科 / 硕博分口径统计</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" onclick="triggerAwardImport()">📥 导入获奖Excel</button>
          <button class="btn btn-outline" onclick="openAwardManualAdd()">➕ 手动添加</button>
          <button class="btn btn-outline" onclick="openAwardDuplicateReview()">🔍 重复检测</button>
          <button class="btn btn-outline" onclick="exportAwards()">📤 导出</button>
        </div>
      </div>
      <!-- 拖拽上传区 -->
      <div class="drop-zone" id="awardDropZone" style="margin:4px 16px 12px" onclick="triggerAwardImport()"
           ondragover="handleAwardDragOver(event)" ondragleave="handleAwardDragLeave(event)" ondrop="handleAwardDrop(event)">
        <div class="drop-icon">📄</div>
        <div class="drop-text">拖拽获奖 Excel 到此处，或点击选择文件</div>
        <div class="drop-hint">支持「在线收集表导出的明细表」或「专业×等级矩阵表」两种格式，自动识别 · 每次导入按多学年综合结果处理，无需选学年，学年按获奖时间判断</div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:0 16px">
        <div class="tabs" id="awardScopeTabs" style="margin:0">
          <button class="tab ${state.awardScope === '' ? 'active' : ''}" onclick="switchAwardScope('', this)">全员</button>
          <button class="tab ${state.awardScope === '本科' ? 'active' : ''}" onclick="switchAwardScope('本科', this)">本科</button>
          <button class="tab ${state.awardScope === '硕博' ? 'active' : ''}" onclick="switchAwardScope('硕博', this)">硕博</button>
        </div>
        <button class="btn btn-sm btn-outline" id="awardClearScopeBtn" onclick="clearAwardsByScope(state.awardScope || '')"
                style="color:#C53030;border-color:#FEB2B2">🗑 清空当前口径</button>
      </div>
      <div class="tabs" id="awardTabs">
        <button class="tab active" onclick="switchAwardTab('stats', this)">统计分析</button>
        <button class="tab" onclick="switchAwardTab('list', this)">获奖明细</button>
      </div>
      <div id="awardTabContent"></div>
    </div>
  `;
  updateAwardClearBtn();
  renderAwardStats();
};

// 更新「清空当前口径」按钮文字，使全员/本科/硕博各自对应清晰的清空入口
function updateAwardClearBtn() {
  const el = document.getElementById('awardClearScopeBtn');
  if (!el) return;
  const label = awardScopeLabel(state.awardScope || '');
  el.textContent = `🗑 清空${label}数据`;
}
// 切换统计口径（全员 / 本科 / 硕博），同时作用于统计分析与获奖明细
function switchAwardScope(scope, btn) {
  state.awardScope = scope;
  document.querySelectorAll('#awardScopeTabs .tab').forEach(t => t.classList.remove('active'));
  if (btn) btn.classList.add('active');
  updateAwardClearBtn();
  const activeTab = document.querySelector('#awardTabs .tab.active');
  if (activeTab && activeTab.textContent.includes('明细')) renderAwardList();
  else renderAwardStats();
}

function switchAwardTab(tab, btn) {
  document.querySelectorAll('#awardTabs .tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  if (tab === 'stats') renderAwardStats();
  else if (tab === 'list') renderAwardList();
}

// 获奖统计分析：三口径总览 + 当前口径各类奖项总数 + 分布图
function renderAwardStats() {
  const container = document.getElementById('awardTabContent');
  if (state.charts.awardLevel) { state.charts.awardLevel.destroy(); state.charts.awardLevel = null; }
  if (state.charts.awardType) { state.charts.awardType.destroy(); state.charts.awardType = null; }
  const all = cleanAwards(state.awards);
  if (all.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="empty-icon">🏅</div><div class="empty-text">暂无获奖数据，请导入获奖 Excel 或手动添加</div></div>';
    return;
  }
  const scope = state.awardScope || '';
  const map = buildAwardStudentMap();
  const dedupeOn = isAwardDedupeOn();
  const scopeRows = [
    { key: '', label: '全员' },
    { key: '本科', label: '本科' },
    { key: '硕博', label: '硕博（硕士+博士）' }
  ].map(x => {
    const raw = filterAwardsByScope(all, x.key, map);
    const dd = dedupeGroupAwards(raw);
    return { ...x, s: awardLevelSummary(dedupeOn ? dd.list : raw, raw), dup: dd.groupDupCount };
  });
  const totalDup = dedupeGroupAwards(all).groupDupCount;
  const toggleBarHTML = `
    <div class="card" style="margin:16px 16px 0;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
      <div style="font-size:13px;color:var(--text-muted);line-height:1.6;flex:1;min-width:260px">
        <strong style="color:var(--text-title)">🛡 集体奖去重计数</strong>：同一集体奖（相同奖项名称 + 相同年份）由多名成员各自填报时，统计总数只算 <strong>1 项</strong>；年份不同分别计数。
        ${dedupeOn
          ? `当前已合并 <strong style="color:#E53E3E">${totalDup}</strong> 条重复填报，汇报口径更真实。`
          : `当前显示原始填报人次（未去重，可能含集体奖重复）。`}
        <br><span style="font-size:12px">个人详情页与「获奖明细」仍保留每位同学的完整记录，不受去重影响。</span>
      </div>
      <button class="btn btn-sm ${dedupeOn ? 'btn-primary' : 'btn-outline'}" onclick="toggleAwardDedupe()">${dedupeOn ? '✓ 已去重（点此看原始人次）' : '开启去重（推荐汇报用）'}</button>
    </div>
  `;
  const brokenCount = findBrokenAwards(all).length;
  const brokenBarHTML = brokenCount > 0 ? `
    <div class="card" style="margin:16px 16px 0;padding:12px 16px;border-left:3px solid #E53E3E;background:#FFF5F5">
      <div style="font-size:13px;color:#742A2A;line-height:1.6">
        <strong>⚠ 检测到 ${brokenCount} 条旧版残缺获奖记录</strong>（名称以「年X月…」开头、获奖时间为空，年份在早期导入时被误删，如「年5月 获…」）。
        这类记录年份已丢失，无法自动补全：请点击下方「清除残缺记录」，再<strong>重新导入原始获奖 Excel</strong>，即可恢复正确的奖项名称与获奖时间。
      </div>
      <div style="margin-top:8px"><button class="btn btn-sm btn-outline" onclick="cleanBrokenAwards()" style="color:#C53030;border-color:#C53030">清除 ${brokenCount} 条残缺记录</button></div>
    </div>
  ` : '';
  const overviewHTML = brokenBarHTML + toggleBarHTML + `
    <div class="card" style="margin:16px 16px 16px;padding:16px">
      <div class="card-title">📊 全员 / 本科 / 硕博 获奖总览 <span style="font-size:12px;font-weight:400;color:var(--text-muted)">（${dedupeOn ? '集体奖已去重' : '原始填报人次'}）</span></div>
      <div class="table-wrapper" style="margin-top:10px">
        <table class="data-table">
          <thead><tr><th>统计口径</th><th>国家级</th><th>省部级</th><th>校级</th><th>院级</th><th>${dedupeOn ? '奖项数(去重)' : '获奖人次'}</th><th>获奖学生</th></tr></thead>
          <tbody>
            ${scopeRows.map(x => `<tr ${x.key === scope ? 'style="font-weight:700;background:var(--bg-light)"' : ''}>
              <td>${x.label}</td>${AWARD_LEVELS.map(l => `<td>${x.s[l]}</td>`).join('')}<td>${x.s.total}</td><td>${x.s.winners}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:8px">按学生库「学历层次」归类（本科 / 硕士 / 博士，硕博=硕士+博士）；未匹配到学历层次的记录仅计入「全员」。「获奖学生」按实际人数统计，不因集体奖去重而减少。</div>
    </div>
  `;
  const rawScoped = filterAwardsByScope(all, scope, map);
  const dedupResult = dedupeGroupAwards(rawScoped);
  const awards = dedupeOn ? dedupResult.list : rawScoped;
  if (awards.length === 0) {
    container.innerHTML = overviewHTML + `<div class="empty-state"><div class="empty-icon">🏅</div><div class="empty-text">「${awardScopeLabel(scope)}」口径下暂无获奖数据</div></div>`;
    return;
  }
  const scopeLabel = awardScopeLabel(scope);
  // 等级 × 类型 交叉统计
  const cross = {};
  AWARD_LEVELS.forEach(l => { cross[l] = { '个人': 0, '集体': 0 }; });
  awards.forEach(a => {
    const lv = AWARD_LEVELS.includes(a.awardLevel) ? a.awardLevel : '其他';
    if (!cross[lv]) cross[lv] = { '个人': 0, '集体': 0 };
    const tp = AWARD_TYPES.includes(a.awardType) ? a.awardType : '个人';
    cross[lv][tp]++;
  });
  const levelCounts = {};
  AWARD_LEVELS.forEach(l => { levelCounts[l] = awards.filter(a => a.awardLevel === l).length; });
  const typeCounts = { '个人': awards.filter(a => a.awardType === '个人').length, '集体': awards.filter(a => a.awardType === '集体').length };
  // 获奖学生按原始记录统计，集体奖去重不减少实际获奖人数
  const winnerCount = new Set(rawScoped.map(a => a.studentId).filter(Boolean)).size;

  container.innerHTML = overviewHTML + `
    <div class="stat-grid" style="margin:0 16px 16px">
      <div class="stat-card" style="border-left-color:#E53E3E"><div class="stat-label">国家级</div><div class="stat-value">${levelCounts['国家级']}</div></div>
      <div class="stat-card" style="border-left-color:#DD6B20"><div class="stat-label">省部级</div><div class="stat-value">${levelCounts['省部级']}</div></div>
      <div class="stat-card" style="border-left-color:#3182CE"><div class="stat-label">校级</div><div class="stat-value">${levelCounts['校级']}</div></div>
      <div class="stat-card" style="border-left-color:#38A169"><div class="stat-label">院级</div><div class="stat-value">${levelCounts['院级']}</div></div>
      <div class="stat-card" style="border-left-color:#805AD5"><div class="stat-label">${dedupeOn ? '奖项数(去重)' : '获奖人次'}</div><div class="stat-value">${awards.length}</div></div>
      <div class="stat-card" style="border-left-color:#00B5AD"><div class="stat-label">获奖学生</div><div class="stat-value">${winnerCount}</div></div>
    </div>
    <div class="rank-change-grid" style="margin:0 16px 16px">
      <div class="card" style="padding:16px">
        <div class="card-title">📊 ${escapeHtml(scopeLabel)} · 各级别获奖数量</div>
        <div class="chart-container" style="height:240px"><canvas id="awardLevelChart"></canvas></div>
      </div>
      <div class="card" style="padding:16px">
        <div class="card-title">👥 ${escapeHtml(scopeLabel)} · 个人 / 集体 分布</div>
        <div class="chart-container" style="height:240px"><canvas id="awardTypeChart"></canvas></div>
      </div>
    </div>
    <div class="card" style="margin:0 16px 16px;padding:16px">
      <div class="card-title">📋 ${escapeHtml(scopeLabel)} · 各级别 × 类型 明细统计</div>
      <div class="table-wrapper" style="margin-top:10px">
        <table class="data-table">
          <thead><tr><th>获奖级别</th><th>个人</th><th>集体</th><th>合计</th></tr></thead>
          <tbody>
            ${AWARD_LEVELS.map(l => `<tr><td>${l}</td><td>${cross[l]['个人']}</td><td>${cross[l]['集体']}</td><td style="font-weight:700">${cross[l]['个人'] + cross[l]['集体']}</td></tr>`).join('')}
            <tr style="font-weight:700;background:var(--bg-light)"><td>合计</td><td>${typeCounts['个人']}</td><td>${typeCounts['集体']}</td><td>${awards.length}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
    ${renderAwardTopList(rawScoped, scopeLabel)}
  `;
  // 绘制图表
  if (state.charts.awardLevel) { state.charts.awardLevel.destroy(); state.charts.awardLevel = null; }
  if (state.charts.awardType) { state.charts.awardType.destroy(); state.charts.awardType = null; }
  const levelCtx = document.getElementById('awardLevelChart');
  if (levelCtx) state.charts.awardLevel = new Chart(levelCtx.getContext('2d'), {
    type: 'bar',
    data: { labels: AWARD_LEVELS, datasets: [{ label: '获奖数量', data: AWARD_LEVELS.map(l => levelCounts[l]), backgroundColor: ['#E53E3E','#DD6B20','#3182CE','#38A169'] }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });
  const typeCtx = document.getElementById('awardTypeChart');
  if (typeCtx) state.charts.awardType = new Chart(typeCtx.getContext('2d'), {
    type: 'doughnut',
    data: { labels: ['个人', '集体'], datasets: [{ data: [typeCounts['个人'], typeCounts['集体']], backgroundColor: ['#805AD5','#00B5AD'] }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
  });
}

// 获奖最多的学生 Top10
function renderAwardTopList(awards, scopeLabel) {
  const byStudent = {};
  awards.forEach(a => {
    if (!a.studentId) return;
    if (!byStudent[a.studentId]) byStudent[a.studentId] = { name: a.studentName || '', count: 0, top: '' };
    byStudent[a.studentId].count++;
    const lvIdx = AWARD_LEVELS.indexOf(a.awardLevel);
    if (lvIdx >= 0 && (!byStudent[a.studentId].top || lvIdx < AWARD_LEVELS.indexOf(byStudent[a.studentId].top))) byStudent[a.studentId].top = a.awardLevel;
  });
  const top = Object.entries(byStudent).map(([sid, v]) => ({ sid, ...v })).sort((a, b) => b.count - a.count).slice(0, 10);
  if (top.length === 0) return '';
  return `
    <div class="card" style="margin:0 16px 16px;padding:16px">
      <div class="card-title">🏆 ${escapeHtml(scopeLabel || '全员')} · 获奖数量 Top10 学生</div>
      <div class="table-wrapper" style="margin-top:10px">
        <table class="data-table">
          <thead><tr><th>排名</th><th>姓名</th><th>获奖次数</th><th>最高级别</th></tr></thead>
          <tbody>
            ${top.map((t, i) => `<tr class="row-clickable" title="点击查看 ${t.name} 详情" onclick="showStudentDetail(${t.sid})"><td><span class="tag ${i < 3 ? 'tag-red' : 'tag-blue'}">${i + 1}</span></td><td>${t.name}</td><td style="font-weight:700">${t.count}</td><td>${t.top || '-'}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// 获奖明细列表（仅列有获奖记录的学生；按当前口径全员/本科/硕博 + 级别/类型/专业筛选）
function renderAwardList() {
  const container = document.getElementById('awardTabContent');
  const scopedAll = filterAwardsByScope(state.awards, state.awardScope || '');
  if (scopedAll.length === 0) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">📋</div><div class="empty-text">「${awardScopeLabel(state.awardScope || '')}」口径下暂无获奖数据</div></div>`;
    return;
  }
  const majors = [...new Set(scopedAll.map(a => a.major).filter(Boolean))].sort();
  container.innerHTML = `
    <div style="margin:16px 16px 0;font-size:13px;color:var(--text-muted)">当前口径：<strong style="color:var(--text-title)">${awardScopeLabel(state.awardScope || '')}</strong></div>
    <div class="filter-bar" style="margin:16px">
      <select class="select" id="awardFEdu" onchange="updateAwardList()"><option value="">全部学历层次</option>${CAREER_LEVELS.map(l => `<option value="${l}">${l}</option>`).join('')}</select>
      <select class="select" id="awardFLevel" onchange="updateAwardList()"><option value="">全部级别</option>${AWARD_LEVELS.map(l => `<option value="${l}">${l}</option>`).join('')}</select>
      <select class="select" id="awardFType" onchange="updateAwardList()"><option value="">全部类型</option>${AWARD_TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}</select>
      <select class="select" id="awardFMajor" onchange="updateAwardList()"><option value="">全部专业</option>${majors.map(m => `<option value="${m}">${m}</option>`).join('')}</select>
      <input type="text" class="input" id="awardFSearch" placeholder="🔍 姓名/奖项名称…" oninput="updateAwardList()" style="min-width:160px" />
    </div>
    <div class="table-wrapper" style="margin:0 16px 16px">
      <table class="data-table">
        <thead><tr><th>姓名</th><th>学历层次</th><th>专业</th><th>获奖级别</th><th>类型</th><th>奖项名称</th><th>获奖时间</th><th>备注</th><th></th></tr></thead>
        <tbody id="awardListBody"></tbody>
      </table>
    </div>
  `;
  updateAwardList();
}

function updateAwardList() {
  const body = document.getElementById('awardListBody');
  if (!body) return;
  const fEdu = document.getElementById('awardFEdu')?.value || '';
  const fLevel = document.getElementById('awardFLevel')?.value || '';
  const fType = document.getElementById('awardFType')?.value || '';
  const fMajor = document.getElementById('awardFMajor')?.value || '';
  const kw = (document.getElementById('awardFSearch')?.value || '').trim().toLowerCase();
  const map = buildAwardStudentMap();
  let rows = filterAwardsByScope(state.awards, state.awardScope || '', map).filter(a => {
    if (fEdu && getAwardStudentLevel(a, map) !== fEdu) return false;
    if (fLevel && a.awardLevel !== fLevel) return false;
    if (fType && a.awardType !== fType) return false;
    if (fMajor && (a.major || '') !== fMajor) return false;
    if (kw && !((a.studentName || '').toLowerCase().includes(kw) || (a.awardName || '').toLowerCase().includes(kw))) return false;
    return true;
  });
  const lvRank = (v) => { const i = AWARD_LEVELS.indexOf(v); return i < 0 ? 99 : i; };
  rows.sort((a, b) => lvRank(a.awardLevel) - lvRank(b.awardLevel) || (a.awardDate || '').localeCompare(b.awardDate || '') || (a.studentName || '').localeCompare(b.studentName || ''));
  const lvTag = { '国家级': 'tag-red', '省部级': 'tag-orange', '校级': 'tag-blue', '院级': 'tag-green' };
  body.innerHTML = rows.map(a => `
    <tr>
      <td>${a.studentId ? `<a href="javascript:void(0)" onclick="showStudentDetail(${a.studentId})" style="color:var(--primary)">${a.studentName || '-'}</a>` : (a.studentName || '-')}</td>
      <td>${getAwardStudentLevel(a, map) || '—'}</td>
      <td>${a.major || '-'}</td>
      <td><span class="tag ${lvTag[a.awardLevel] || 'tag-blue'}">${a.awardLevel || '-'}</span></td>
      <td>${a.awardType || '-'}</td>
      <td>${a.awardName || '-'}</td>
      <td>${a.awardDate || '-'}</td>
      <td>${a.remark || '-'}</td>
      <td><button class="btn btn-sm btn-outline" onclick="deleteAward(${a.id})">删</button></td>
    </tr>
  `).join('') || '<tr><td colspan="9"><div class="empty-state"><div class="empty-text">无符合条件的记录</div></div></td></tr>';
}

async function deleteAward(id) {
  if (!confirm('确认删除这条获奖记录？')) return;
  await dbDelete('awards', id);
  state.awards = await loadAwards();
  renderAwardList();
  showToast('已删除', 'success');
}

// ---------- 生涯规划 ----------
const CAREER_GOALS = ['考研', '考公', '就业求职', '出国留学', '暂未规划', '其他'];
const CAREER_GOAL_COLORS = ['#1E4E8C', '#38A169', '#D69E2E', '#E53E3E', '#718096', '#9F7AEA'];
const CAREER_LEVELS = ['本科', '硕士', '博士'];

// 将生涯规划目标（可能是"考研+就业""考公（已签三方）"等详细谈话记录）智能归类到标准类别。
// 归类优先级：暂未规划 > 考研 > 考公 > 出国留学 > 就业求职 > 其他。
// 含升学/考试意向的优先归入对应类别（如"考研+就业"→考研、"考公+就业"→考公）；
// 非"暂未规划"但无法识别的记录归入"其他"，避免被误算成"暂未规划"。
function classifyCareerGoal(raw) {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return '暂未规划';
  const s = v.replace(/\s+/g, '');
  // 明确的"暂未规划"类表述（整体就是这个意思，而非记录里恰好提到）
  if (/^(暂未规划|未规划|暂无规划|没有规划|没想好|待定|暂未确定|未确定|暂无目标|不明确)$/.test(s)) return '暂未规划';
  // 考研 / 升学（优先级最高，兼容"考研+就业""准备考研同时找工作"等）
  if (/考研|读研|升学|研究生|保研|推免|考博|深造|专硕|学硕|拟考研/.test(s)) return '考研';
  // 考公 / 编制
  if (/考公|公务员|选调|事业编|编制|事业单位|公考|考编|国网|烟草|银行/.test(s)) return '考公';
  // 出国 / 留学
  if (/出国|留学|境外|海外|雅思|托福|gre|gmat|港澳|海外名校/i.test(s)) return '出国留学';
  // 就业 / 求职（记录里单独提到或组合里未命中前面几类）
  if (/就业|求职|找工作|工作|签约|入职|实习|三方|择业|应聘|招聘/.test(s)) return '就业求职';
  // 其余非"暂未规划"的详细记录：无法可靠识别 → 其他
  return '其他';
}

// 统一归类入口：手动指定（careerGoalOverride）优先，否则用自动归类。
// 返回 { goal:生效分类, auto:自动分类, manual:手动分类或'' }，全站生涯统计都走这里。
function getCareerGoalInfo(s) {
  const auto = classifyCareerGoal(s && s.careerGoal);
  const ov = String((s && s.careerGoalOverride) || '').trim();
  const manual = CAREER_GOALS.includes(ov) ? ov : '';
  return { goal: manual || auto, auto, manual };
}
function getCareerGoal(s) { return getCareerGoalInfo(s).goal; }

// 名单弹窗内手动调整某学生的归类（value 为空表示恢复自动归类）
async function changeCareerGoalOverride(id, value) {
  const s = state.students.find(x => x.id === id);
  if (!s) return;
  const v = CAREER_GOALS.includes(value) ? value : '';
  if (v) s.careerGoalOverride = v; else delete s.careerGoalOverride;
  s.updatedAt = Date.now();
  await dbPut('students', s); // 自动触发云同步；学生信息页再次打开读到最新值
  const idx = state.students.findIndex(x => x.id === id);
  if (idx >= 0) state.students[idx] = s;
  showToast(v ? `归类已手动调整为「${v}」` : '已恢复自动归类', 'success');
  // 归类可能变化 → 按原范围重算名单与统计（该生可能移出当前类目）
  if (state.careerGoalModalCtx) {
    const { goal, filters } = state.careerGoalModalCtx;
    showCareerGoalStudents(goal, filters);
  }
  const careerContainer = document.getElementById('careerContent');
  if (careerContainer) renderCareerByLevel();
}

// 将学生库中的学历层次归一到 本科/硕士/博士 三档（兼容"硕士研究生/博士研究生/硕士/博士"等写法）
function normalizeCareerLevel(val) {
  const v = String(val || '').trim();
  if (v.includes('博士')) return '博士';
  if (v.includes('硕士')) return '硕士';
  if (v.includes('本科')) return '本科';
  return '';
}

MODULE_RENDERERS.career = async function(container) {
  state.students = await dbGetAll('students');
  if (!CAREER_LEVELS.includes(state.careerLevel)) state.careerLevel = ''; // 空=全部（残留的旧值自动重置）
  const levels = CAREER_LEVELS;
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">🎯 生涯规划大数据</div>
          <div class="card-subtitle">按学历层次分开统计 · 本科 / 硕士 / 博士</div>
        </div>
      </div>
      <div class="tabs" id="careerLevelTabs">
        <button class="tab ${state.careerLevel === '' ? 'active' : ''}" onclick="switchCareerLevel('', this)">全部层次</button>
        ${levels.map(l => `<button class="tab ${state.careerLevel === l ? 'active' : ''}" onclick="switchCareerLevel('${escapeHtml(l)}', this)">${escapeHtml(l)}</button>`).join('')}
      </div>
    </div>
    <div id="careerContent"></div>
  `;
  renderCareerByLevel();
};

// 切换学历层次（重新渲染统计内容）
function switchCareerLevel(level, btn) {
  state.careerLevel = level;
  document.querySelectorAll('#careerLevelTabs .tab').forEach(t => t.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderCareerByLevel();
}

// 按当前选中的学历层次渲染生涯规划全部统计栏目
function renderCareerByLevel() {
  const container = document.getElementById('careerContent');
  if (!container) return;
  // 销毁旧图表，避免重复 canvas 报错
  ['careerPie2', 'careerBar', 'careerClassBar', 'careerLevelCompare'].forEach(k => {
    if (state.charts[k]) { state.charts[k].destroy(); state.charts[k] = null; }
  });
  const level = state.careerLevel || '';
  const scoped = level ? state.students.filter(s => normalizeCareerLevel(s.gradeLevel) === level) : state.students;
  const goals = {}; CAREER_GOALS.forEach(g => goals[g] = 0);
  const classGoals = {};
  scoped.forEach(s => {
    const goal = getCareerGoal(s);
    goals[goal]++;
    const cn = s.className || '未分班';
    if (!classGoals[cn]) { classGoals[cn] = {}; CAREER_GOALS.forEach(g => classGoals[cn][g] = 0); }
    classGoals[cn][goal]++;
  });
  const total = scoped.length;
  const scopeLabel = level || '全部学历层次';

  container.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div class="card-header">
        <div class="card-title">📊 ${escapeHtml(scopeLabel)} · 生涯目标统计 <span class="tag tag-blue">${total} 人</span></div>
        <div class="card-action-group">
          <button class="btn btn-outline btn-sm" onclick="exportCareerSummary()" title="导出当前生涯目标统计表">📤 导出统计</button>
          <button class="btn btn-outline btn-sm" onclick="exportCareerAll()" title="导出全部统计，含多个工作表">📦 导出全部</button>
        </div>
      </div>
      <div class="stat-grid">
        ${CAREER_GOALS.map(goal => {
          const count = goals[goal];
          const pct = total > 0 ? ((count / total) * 100).toFixed(1) : 0;
          const idx = CAREER_GOALS.indexOf(goal);
          return `<div class="stat-card stat-card-clickable ${['stat-blue','stat-green','stat-orange','stat-red','stat-orange','stat-blue'][idx]}" onclick="showCareerGoalStudents('${goal}')" title="点击查看「${goal}」学生名单">
            <div class="stat-value">${count}</div>
            <div class="stat-label">${goal} (${pct}%) <span class="stat-drill-hint">名单 ›</span></div>
          </div>`;
        }).join('')}
      </div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="card-header"><div class="card-title">${escapeHtml(scopeLabel)} · 生涯规划总览</div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
        <div class="chart-container"><canvas id="careerPie2"></canvas></div>
        <div class="chart-container"><canvas id="careerBar"></canvas></div>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="card-header"><div class="card-title">${escapeHtml(scopeLabel)} · 各班级生涯规划分布</div></div>
      <div class="chart-container"><canvas id="careerClassBar"></canvas></div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="card-header">
        <div class="card-title">${escapeHtml(scopeLabel)} · 班级明细</div>
        <button class="btn btn-outline btn-sm" onclick="exportCareerClassDetail()" title="导出当前班级明细表">📤 导出表格</button>
      </div>
      <div class="table-wrapper">
        <table class="data-table">
          <thead><tr><th>班级</th>${CAREER_GOALS.map(g => `<th>${g}</th>`).join('')}<th>合计</th></tr></thead>
          <tbody>
            ${Object.keys(classGoals).sort().map(cn => {
              const g = classGoals[cn];
              const sum = CAREER_GOALS.reduce((a, k) => a + g[k], 0);
              return `<tr><td>${escapeHtml(cn)}</td>${CAREER_GOALS.map(k => `<td class="cell-clickable" onclick="showCareerGoalStudents('${k}', {className:decodeURIComponent('${encodeURIComponent(cn)}')})" title="查看${escapeHtml(cn)}的「${k}」学生名单">${g[k]}</td>`).join('')}<td><strong>${sum}</strong></td></tr>`;
            }).join('') || `<tr><td colspan="${CAREER_GOALS.length + 2}">暂无数据</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="card-header">
        <div class="card-title">📈 各学历层次生涯目标对比（全部层次）</div>
        <button class="btn btn-outline btn-sm" onclick="exportCareerLevelCompare()" title="导出学历层次对比表">📤 导出表格</button>
      </div>
      <div class="chart-container"><canvas id="careerLevelCompare"></canvas></div>
      <div class="table-wrapper" style="margin-top:12px">
        <table class="data-table">
          <thead><tr><th>学历层次</th>${CAREER_GOALS.map(g => `<th>${g}</th>`).join('')}<th>合计</th></tr></thead>
          <tbody>
            ${levelsTableRows()}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card ai-analysis-card">
      <div class="card-header">
        <div>
          <div class="card-title">🤖 AI 智能分析（本地生成 · 隐私安全）</div>
          <div class="card-subtitle">基于当前「${escapeHtml(scopeLabel)}」统计数据自动生成，全程不联网、不含学生个人隐私</div>
        </div>
        <div class="card-action-group">
          <button class="btn btn-outline btn-sm" onclick="refreshCareerAI()" title="按当前数据重新生成分析">🔄 重新分析</button>
          <button class="btn btn-outline btn-sm" onclick="copyCareerDigest()" title="复制脱敏统计摘要，可粘贴到外部AI深入分析">📋 复制脱敏摘要</button>
        </div>
      </div>
      <div id="careerAIBox" class="ai-insight-box"></div>
      <div class="ai-privacy-note">🔒 脱敏摘要仅包含人数与班级等群体统计，不含任何姓名、学号、手机号等个人信息，可放心粘贴到豆包 / DeepSeek 等外部 AI 工具深入分析。</div>
    </div>
  `;

  // 饼图
  const ctx1 = document.getElementById('careerPie2').getContext('2d');
  state.charts.careerPie2 = new Chart(ctx1, {
    type: 'pie',
    data: {
      labels: CAREER_GOALS,
      datasets: [{ data: CAREER_GOALS.map(g => goals[g]), backgroundColor: CAREER_GOAL_COLORS, borderWidth: 2, borderColor: '#fff' }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, title: { display: true, text: scopeLabel + ' 生涯目标占比' } } }
  });

  // 柱状图
  const ctx2 = document.getElementById('careerBar').getContext('2d');
  state.charts.careerBar = new Chart(ctx2, {
    type: 'bar',
    data: { labels: CAREER_GOALS, datasets: [{ label: scopeLabel, data: CAREER_GOALS.map(g => goals[g]), backgroundColor: '#1E4E8C' }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { title: { display: true, text: scopeLabel + ' 生涯目标人数分布' } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
  });

  // 班级堆叠柱状图
  const ctx3 = document.getElementById('careerClassBar').getContext('2d');
  const classNames = Object.keys(classGoals).sort();
  state.charts.careerClassBar = new Chart(ctx3, {
    type: 'bar',
    data: {
      labels: classNames,
      datasets: CAREER_GOALS.map((goal, i) => ({
        label: goal,
        data: classNames.map(cn => classGoals[cn][goal]),
        backgroundColor: CAREER_GOAL_COLORS[i]
      }))
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } } }, plugins: { title: { display: true, text: scopeLabel + ' 各班级生涯规划堆叠图' } } }
  });

  // 各学历层次对比堆叠柱状图
  const lvData = careerLevelStats();
  const lvNames = lvData.map(x => x.level);
  const ctx4 = document.getElementById('careerLevelCompare').getContext('2d');
  state.charts.careerLevelCompare = new Chart(ctx4, {
    type: 'bar',
    data: {
      labels: lvNames,
      datasets: CAREER_GOALS.map((goal, i) => ({
        label: goal,
        data: lvData.map(x => x.goals[goal]),
        backgroundColor: CAREER_GOAL_COLORS[i]
      }))
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } } }, plugins: { title: { display: true, text: '各学历层次生涯目标人数对比' } } }
  });

  // 填充 AI 智能分析卡片
  refreshCareerAI();
}

// 计算各学历层次的生涯目标统计
function careerLevelStats() {
  return CAREER_LEVELS.map(level => {
    const list = state.students.filter(s => normalizeCareerLevel(s.gradeLevel) === level);
    const goals = {}; CAREER_GOALS.forEach(g => goals[g] = 0);
    list.forEach(s => {
      const goal = getCareerGoal(s);
      goals[goal]++;
    });
    return { level, count: list.length, goals };
  });
}

// 各学历层次对比表格行
function levelsTableRows() {
  const stats = careerLevelStats();
  return stats.map(x => {
    const sum = CAREER_GOALS.reduce((a, g) => a + x.goals[g], 0);
    return `<tr><td>${escapeHtml(x.level)}</td>${CAREER_GOALS.map(g => `<td class="cell-clickable" onclick="showCareerGoalStudents('${g}', {level:'${x.level}'})" title="查看${x.level}的「${g}」学生名单">${x.goals[g]}</td>`).join('')}<td><strong>${sum}</strong></td></tr>`;
  }).join('') || `<tr><td colspan="${CAREER_GOALS.length + 2}">暂无数据</td></tr>`;
}

// 点击生涯目标统计类目/明细数字，弹出该类目下的具体学生名单
// filters 可选：{ level: '本科'|'硕士'|'博士', className: 'xxx' }，用于班级明细/学历对比下钻
function showCareerGoalStudents(goal, filters) {
  filters = filters || {};
  // 记住本次弹窗上下文，供编辑目标后归类变化时按同样范围重算名单
  state.careerGoalModalCtx = { goal, filters: { ...filters } };
  const level = (filters.level !== undefined ? filters.level : (state.careerLevel || ''));
  const className = filters.className || '';
  let scoped = level ? state.students.filter(s => normalizeCareerLevel(s.gradeLevel) === level) : state.students;
  if (className) scoped = scoped.filter(s => (s.className || '未分班') === className);
  const list = scoped.filter(s => getCareerGoal(s) === goal);

  const scopeBits = [level ? level : '全部学历层次'];
  if (className) scopeBits.push(className);
  const scopeLabel = scopeBits.join(' · ');
  const idx = CAREER_GOALS.indexOf(goal);
  const color = CAREER_GOAL_COLORS[idx] || '#1E4E8C';

  const bodyHTML = `
    <div style="margin-bottom:12px;padding:10px 12px;background:var(--bg-blue);border-radius:8px;font-size:13px;color:var(--text-muted);line-height:1.7">
      筛选范围：<strong style="color:var(--text-title)">${escapeHtml(scopeLabel)}</strong> ／
      生涯目标归类：<strong style="color:${color}">${escapeHtml(goal)}</strong> ／
      共 <strong style="color:var(--text-title)">${list.length}</strong> 人
      <div style="font-size:12px;margin-top:2px">「生涯规划目标」可点击编辑并自动同步；右侧下拉可手动调整归类，分错的选「其他」即可，也可随时改回自动归类。</div>
    </div>
    ${list.length > 0 ? `
      <div class="table-wrapper">
        <table class="data-table">
          <thead><tr><th>序号</th><th>姓名</th><th>学号</th><th>专业</th><th>班级</th><th>学历层次</th><th>生涯规划目标（原文·可编辑）</th><th>归类（可调整）</th></tr></thead>
          <tbody>
            ${list.map((s, i) => {
              const gi = getCareerGoalInfo(s);
              return `<tr>
              <td class="row-seq">${i + 1}</td>
              <td>${escapeHtml(s.name || '-')}</td>
              <td>${escapeHtml(s.studentId || '-')}</td>
              <td>${escapeHtml(s.major || '-')}</td>
              <td>${escapeHtml(s.className || '-')}</td>
              <td>${escapeHtml(normalizeCareerLevel(s.gradeLevel) || s.gradeLevel || '-')}</td>
              <td style="white-space:normal;max-width:280px">${renderCareerGoalCell(s)}</td>
              <td style="white-space:nowrap">
                <select class="goal-override-select ${gi.manual ? 'manual' : ''}" onchange="changeCareerGoalOverride(${s.id}, this.value)" title="手动调整归类">
                  <option value="" ${gi.manual ? '' : 'selected'}>自动：${gi.auto}</option>
                  ${CAREER_GOALS.map(g => `<option value="${g}" ${gi.goal === g ? 'selected' : ''}>${g}</option>`).join('')}
                </select>
              </td>
            </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    ` : '<div class="empty-state"><div class="empty-text">该范围内暂无学生</div></div>'}
    <datalist id="careerGoalSuggestions">
      ${[...new Set(['暂未规划', '考研', '考公', '就业求职', '出国留学', ...state.students.map(s => String(s.careerGoal || '').trim()).filter(Boolean)])].map(v => `<option value="${escapeHtml(v)}"></option>`).join('')}
    </datalist>
  `;
  showModal(`🎯 ${escapeHtml(scopeLabel)} · ${escapeHtml(goal)}名单`, bodyHTML,
    `<button class="btn btn-primary" onclick="exportCareerCurrentList()" title="导出当前名单到本地Excel">📤 导出本名单(${list.length})</button>
     <button class="btn btn-outline" onclick="closeModal()">关闭</button>`);
}

// ========== 生涯规划：导出 / AI 分析 / 脱敏摘要 ==========
// 计算当前范围的生涯统计（导出与 AI 分析共用同一口径）
function computeCareerStats(level) {
  const scoped = level ? state.students.filter(s => normalizeCareerLevel(s.gradeLevel) === level) : state.students;
  const goals = {}; CAREER_GOALS.forEach(g => goals[g] = 0);
  const classGoals = {};
  scoped.forEach(s => {
    const goal = getCareerGoal(s);
    goals[goal]++;
    const cn = s.className || '未分班';
    if (!classGoals[cn]) { classGoals[cn] = {}; CAREER_GOALS.forEach(g => classGoals[cn][g] = 0); }
    classGoals[cn][goal]++;
  });
  return { scoped, goals, classGoals, total: scoped.length, scopeLabel: level || '全部学历层次' };
}

// 汇总表行：各生涯目标人数与占比
function careerSummaryRows(level) {
  const { goals, total, scopeLabel } = computeCareerStats(level);
  const rows = CAREER_GOALS.map(g => ({
    '统计范围': scopeLabel, '生涯目标': g, '人数': goals[g],
    '占比(%)': total ? (goals[g] / total * 100).toFixed(1) : '0.0'
  }));
  rows.push({ '统计范围': scopeLabel, '生涯目标': '合计', '人数': total, '占比(%)': '100.0' });
  return rows;
}

// 班级明细表行
function careerClassRows(level) {
  const { classGoals, scopeLabel } = computeCareerStats(level);
  return Object.keys(classGoals).sort().map(cn => {
    const row = { '统计范围': scopeLabel, '班级': cn };
    CAREER_GOALS.forEach(g => { row[g] = classGoals[cn][g]; });
    row['合计'] = CAREER_GOALS.reduce((a, g) => a + classGoals[cn][g], 0);
    return row;
  });
}

// 学历层次对比表行（固定全部层次）
function careerLevelRows() {
  return careerLevelStats().map(x => {
    const row = { '学历层次': x.level };
    CAREER_GOALS.forEach(g => { row[g] = x.goals[g]; });
    row['合计'] = x.count;
    return row;
  });
}

// 导出：当前生涯目标汇总
function exportCareerSummary() {
  const level = state.careerLevel || '';
  const st = computeCareerStats(level);
  exportToExcel(careerSummaryRows(level), `生涯目标汇总_${st.scopeLabel}_${formatDate(new Date())}.xlsx`, '目标汇总');
  showToast('已导出生涯目标汇总', 'success');
}

// 导出：当前班级明细
function exportCareerClassDetail() {
  const level = state.careerLevel || '';
  const st = computeCareerStats(level);
  const rows = careerClassRows(level);
  if (!rows.length) { showToast('暂无班级数据可导出', 'error'); return; }
  exportToExcel(rows, `生涯班级明细_${st.scopeLabel}_${formatDate(new Date())}.xlsx`, '班级明细');
  showToast('已导出班级明细', 'success');
}

// 导出：各学历层次对比
function exportCareerLevelCompare() {
  const rows = careerLevelRows();
  if (!rows.length) { showToast('暂无数据可导出', 'error'); return; }
  exportToExcel(rows, `生涯学历层次对比_${formatDate(new Date())}.xlsx`, '学历层次对比');
  showToast('已导出学历层次对比', 'success');
}

// 导出：全部统计（多 sheet 工作簿）
function exportCareerAll() {
  const wb = XLSX.utils.book_new();
  const add = (rows, name) => { if (rows && rows.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), name); };
  add(careerSummaryRows(''), '总体目标汇总');
  add(careerClassRows(''), '班级明细(全部)');
  add(careerLevelRows(), '学历层次对比');
  // 各学历层次分别的班级明细
  CAREER_LEVELS.forEach(lv => add(careerClassRows(lv), `${lv}班级明细`));
  XLSX.writeFile(wb, `生涯规划统计全集_${formatDate(new Date())}.xlsx`);
  showToast('已导出全部统计（含多个工作表）', 'success');
}

// 导出：名单弹窗当前分类名单（含姓名学号，导出到本地文件，不联网）
function exportCareerCurrentList() {
  const ctx = state.careerGoalModalCtx;
  if (!ctx) { showToast('名单上下文已失效，请重新打开名单', 'error'); return; }
  const { goal, filters } = ctx;
  const level = filters.level !== undefined ? filters.level : (state.careerLevel || '');
  const className = filters.className || '';
  let scoped = level ? state.students.filter(s => normalizeCareerLevel(s.gradeLevel) === level) : state.students;
  if (className) scoped = scoped.filter(s => (s.className || '未分班') === className);
  const list = scoped.filter(s => getCareerGoal(s) === goal);
  if (!list.length) { showToast('当前名单为空，无需导出', 'error'); return; }
  const rows = list.map((s, i) => {
    const gi = getCareerGoalInfo(s);
    return {
      '序号': i + 1, '姓名': s.name || '', '学号': s.studentId || '',
      '专业': s.major || '', '班级': s.className || '',
      '学历层次': normalizeCareerLevel(s.gradeLevel) || s.gradeLevel || '',
      '生涯规划目标(原文)': String(s.careerGoal || '').trim() || '—',
      '生效归类': gi.goal, '归类来源': gi.manual ? '手动指定' : `自动(${gi.auto})`
    };
  });
  const scope = [level || '全部层次', className, goal].filter(Boolean).join('_');
  exportToExcel(rows, `生涯名单_${scope}_${formatDate(new Date())}.xlsx`, '学生名单');
  showToast(`已导出「${goal}」名单 ${list.length} 人`, 'success');
}

// 本地智能分析：基于当前范围统计数据生成诊断结论（纯前端，不联网、不含学生隐私）
function generateCareerInsights(level) {
  const st = computeCareerStats(level);
  const total = st.total;
  const sections = [];
  if (!total) return [{ title: '暂无数据', items: ['当前范围没有学生数据，请先导入学生信息后再进行分析。'] }];
  const pct = n => (n / total * 100).toFixed(1) + '%';
  const sorted = CAREER_GOALS.map(g => ({ g, n: st.goals[g] })).sort((a, b) => b.n - a.n);
  const top = sorted[0], second = sorted.find(x => x.n > 0 && x.g !== top.g);

  // 1. 总体结构
  const struct = [`当前范围共 <b>${total}</b> 人，主导方向为「<b>${top.g}</b>」${top.n} 人（${pct(top.n)}）`];
  if (second) struct.push(`其次是「${second.g}」${second.n} 人（${pct(second.n)}）`);
  const top3 = sorted.slice(0, 3).reduce((a, x) => a + x.n, 0);
  struct.push(`前三类方向合计 ${top3} 人，占 ${pct(top3)}，${top3 / total >= 0.8 ? '方向较为集中，可针对性开展分类指导' : '方向较为分散，建议分层分类施策'}`);
  sections.push({ title: '整体结构', items: struct });

  // 2. 学历层次特点
  const lv = careerLevelStats().filter(x => x.count > 0);
  if (lv.length) {
    const lvItems = lv.map(x => {
      const lvTop = CAREER_GOALS.slice().sort((a, b) => x.goals[b] - x.goals[a])[0];
      const lvTopN = x.goals[lvTop];
      return `「${x.level}」${x.count} 人，以「${lvTop}」为主（${lvTopN} 人，占 ${(lvTopN / x.count * 100).toFixed(1)}%）`;
    });
    if (lv.length > 1) {
      const primaries = lv.map(x => CAREER_GOALS.slice().sort((a, b) => x.goals[b] - x.goals[a])[0]);
      lvItems.push(new Set(primaries).size > 1 ? '不同学历层次主导方向存在差异，建议按层次分别设计辅导内容' : '各学历层次主导方向一致，可统一开展主题活动');
    }
    sections.push({ title: '学历层次特点', items: lvItems });
  }

  // 3. 班级差异
  const cls = Object.keys(st.classGoals).map(cn => {
    const g = st.classGoals[cn];
    const sum = CAREER_GOALS.reduce((a, k) => a + g[k], 0);
    return { cn, g, sum, kaoyan: g['考研'], rate: sum ? g['考研'] / sum * 100 : 0, undecided: g['暂未规划'] };
  }).filter(x => x.sum > 0);
  let hi = null, lo = null;
  if (cls.length > 1) {
    const byRate = cls.slice().sort((a, b) => b.rate - a.rate);
    hi = byRate[0]; lo = byRate[byRate.length - 1];
    const clsItems = [
      `考研意向最高：${escapeHtml(hi.cn)}（${hi.rate.toFixed(1)}%，${hi.kaoyan}/${hi.sum} 人）`,
      `考研意向最低：${escapeHtml(lo.cn)}（${lo.rate.toFixed(1)}%，${lo.kaoyan}/${lo.sum} 人）`,
      `班级间考研意向差距 ${(hi.rate - lo.rate).toFixed(1)} 个百分点，${hi.rate - lo.rate > 30 ? '差异显著，建议关注低比例班级的升学动员' : '差异处于正常范围'}`
    ];
    sections.push({ title: '班级差异', items: clsItems });
  }

  // 4. 重点关注（不含任何姓名学号）
  const undecided = st.goals['暂未规划'] || 0;
  const other = st.goals['其他'] || 0;
  const focus = [];
  if (undecided > 0) focus.push(`「暂未规划」${undecided} 人（${pct(undecided)}）${undecided / total >= 0.15 ? '，比例偏高，建议尽快开展一对一生涯谈话' : '，建议纳入常规跟踪'}`);
  if (other > 0) focus.push(`「其他」${other} 人（${pct(other)}），多为详细记录未自动识别，可在名单中用「归类」下拉人工确认`);
  if (!focus.length) focus.push('各类目标均已明确归类，暂无需特别关注的结构性风险。');
  sections.push({ title: '重点关注', items: focus });

  // 5. 工作建议
  const advice = [];
  advice.push(`针对占比最高的「${top.g}」群体，组织专题分享会，邀请高年级学长学姐传授经验`);
  if (undecided / total >= 0.1) advice.push('对「暂未规划」学生分批次开展生涯访谈，帮助学生明确方向并记录谈话要点');
  if (other > 0) advice.push('用名单中的归类下拉逐条核实「其他」类记录，提升数据准确性');
  if (cls.length > 1 && hi && hi.rate - lo.rate > 30) advice.push(`推广 ${escapeHtml(hi.cn)} 的升学指导经验，对 ${escapeHtml(lo.cn)} 开展针对性动员`);
  advice.push('定期导出统计表留存，对比不同时间点的结构变化，观察引导成效');
  sections.push({ title: '工作建议', items: advice });

  return sections;
}

// 生成脱敏统计摘要（绝不含姓名/学号/手机等个人隐私，可安全粘贴到外部 AI）
function generateCareerDigest() {
  const st = computeCareerStats('');
  const lines = [];
  lines.push('【生涯规划数据统计摘要 · 已脱敏，不含姓名学号等个人信息】');
  lines.push(`统计学生总数：${st.total} 人`);
  lines.push('');
  lines.push('一、总体目标分布');
  CAREER_GOALS.forEach(g => lines.push(`  - ${g}：${st.goals[g]} 人（${st.total ? (st.goals[g] / st.total * 100).toFixed(1) : '0.0'}%）`));
  lines.push('');
  lines.push('二、各班级目标分布（班级名仅为群体标识）');
  Object.keys(st.classGoals).sort().forEach(cn => {
    const g = st.classGoals[cn];
    const sum = CAREER_GOALS.reduce((a, k) => a + g[k], 0);
    lines.push(`  - ${cn}（${sum}人）：${CAREER_GOALS.map(k => k + g[k]).join('、')}`);
  });
  lines.push('');
  lines.push('三、各学历层次目标分布');
  careerLevelStats().forEach(x => {
    lines.push(`  - ${x.level}（${x.count}人）：${CAREER_GOALS.map(g => g + x.goals[g]).join('、')}`);
  });
  lines.push('');
  lines.push('请基于以上脱敏数据，从结构特点、班级差异、学历层次差异、潜在风险和工作建议五个方面进行分析，给出辅导员可落地的干预建议。');
  return lines.join('\n');
}

// 复制脱敏摘要到剪贴板（含降级方案）
async function copyCareerDigest() {
  const text = generateCareerDigest();
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (!ok) throw new Error('copy failed');
    }
    showToast('脱敏摘要已复制，可粘贴到外部 AI 工具分析', 'success');
  } catch (e) {
    showToast('复制失败，请检查浏览器剪贴板权限', 'error');
  }
}

// 刷新 AI 分析卡片内容（切换学历层次后同步更新）
function refreshCareerAI() {
  const box = document.getElementById('careerAIBox');
  if (!box) return;
  const sections = generateCareerInsights(state.careerLevel || '');
  box.innerHTML = sections.map(sec => `
    <div class="ai-insight-sec">
      <div class="ai-insight-title">${escapeHtml(sec.title)}</div>
      <ul class="ai-insight-list">${sec.items.map(it => `<li>${it}</li>`).join('')}</ul>
    </div>`).join('');
}

// ---------- 竞赛指导 ----------
const COMPETITIONS = {
  '创新创业类': [
    { name: '中国国际大学生创新大赛（原互联网+）', url: 'https://cy.ncss.cn/', desc: '全国最大规模创新创业赛事' },
    { name: '"挑战杯"全国大学生课外学术科技作品竞赛', url: 'https://www.tiaozhanbei.net/', desc: '大学生学术科技顶级赛事' },
    { name: '全国大学生电子商务"创新、创意及创业"挑战赛（三创赛）', url: 'http://www.3chuang.net/', desc: '电子商务领域创新竞赛' },
    { name: '"学创杯"全国大学生创业综合模拟大赛', url: 'http://www.xcbds.com/', desc: '创业模拟实战竞赛' },
    { name: '中国青年创青春大赛（原创青春）', url: 'https://cqc.yeeol.com/', desc: '共青团中央主办创业赛事' },
    { name: 'iCAN大学生创新创业大赛', url: 'http://www.g-ican.com/', desc: '原创微纳领域创新赛事' }
  ],
  '职业规划与就业类': [
    { name: '全国大学生职业规划大赛', url: 'https://zgs.chsi.com.cn/', desc: '大学生职业规划国家级赛事' },
    { name: '全国大学生市场调查与分析大赛（正大杯）', url: 'http://www.china-cssc.org/', desc: '市场调查研究分析竞赛' }
  ],
  '社会实践与志愿服务类': [
    { name: '全国大中专学生"三下乡"社会实践', url: 'https://sxx.youth.cn/', desc: '暑期文化科技卫生三下乡' },
    { name: '"返家乡"社会实践活动', url: 'https://sxx.youth.cn/', desc: '寒假返乡社会实践（与三下乡同一官网）' },
    { name: '大学生志愿服务西部计划', url: 'https://xibu.youth.cn/', desc: '西部志愿服务项目' },
    { name: '中国青年志愿服务项目大赛', url: 'https://zhijh.youth.cn/', desc: '志愿服务领域赛事' }
  ],
  '文化艺术类': [
    { name: '中华经典诵写讲大赛', url: 'https://jdsxj.eduyun.cn/', desc: '经典诵读书法大赛（教育部唯一官网）' },
    { name: '全国大学生艺术展演', url: 'http://www.moe.gov.cn/', desc: '大学生艺术教育成果展（教育部官网入口）' },
    { name: '外研社·国才杯全国英语大赛', url: 'https://uchallenge.unipus.cn/', desc: '英语演讲写作阅读大赛' }
  ],
  '学术科技类': [
    { name: '全国大学生数学建模竞赛', url: 'http://www.mcm.edu.cn/', desc: '数学建模顶级赛事' },
    { name: '全国大学生市场调查与分析大赛', url: 'http://www.china-cssc.org/', desc: '市场调研学术竞赛' },
    { name: '全国大学生广告艺术大赛（大广赛）', url: 'https://www.sun-ada.net/', desc: '广告创意设计赛事' },
    { name: '全国大学生节能减排社会实践与科技竞赛', url: 'https://www.jienengjianpai.org/', desc: '节能减排创新竞赛' }
  ],
  '思政与理论类': [
    { name: '全国高校学生讲思政课公开课展示活动', url: 'http://www.moe.gov.cn/', desc: '大学生讲思政课比赛' },
    { name: '"我心中的思政课"全国高校学生微电影展示活动', url: 'http://www.moe.gov.cn/', desc: '思政主题微电影创作' },
    { name: '全国大学生网络文化节', url: 'http://www.moe.gov.cn/', desc: '网络文化作品创作展示' }
  ]
};

MODULE_RENDERERS.competitions = function(container) {
  let html = '';
  for (const [category, comps] of Object.entries(COMPETITIONS)) {
    html += `<div class="section-title">${category}</div>`;
    html += `<div class="competition-grid">`;
    comps.forEach(c => {
      html += `<a href="${c.url}" target="_blank" rel="noopener noreferrer" class="competition-card">
        <div class="comp-name">${c.name}</div>
        <div class="comp-desc">${c.desc}</div>
        <div class="comp-link">🔗 点击访问官方赛事网站</div>
      </a>`;
    });
    html += `</div>`;
  }
  container.innerHTML = html;
};

// 教学周智能计算
async function getWeekInfo() {
  const semesterStart = await getSetting('semesterStart');
  const totalWeeks = await getSetting('totalWeeks', 20);
  if (!semesterStart) return null;
  const start = new Date(semesterStart);
  const now = new Date();
  const diffDays = Math.floor((now - start) / (1000 * 60 * 60 * 24));
  const week = Math.floor(diffDays / 7) + 1;
  const isOdd = week % 2 === 1;
  return {
    week,
    totalWeeks,
    isOdd,
    isEven: !isOdd,
    inRange: week > 0 && week <= totalWeeks,
    weekType: isOdd ? '单周' : '双周',
    label: `第${week}周·${isOdd ? '单周' : '双周'}`
  };
}

// 判断某门课在本周是否上课
function isCourseThisWeek(course, weekInfo) {
  if (!weekInfo) return true; // 未设置学期时全部显示
  if (!course.weekType || course.weekType === 'all') return true;
  if (course.weekType === 'odd') return weekInfo.isOdd;
  if (course.weekType === 'even') return weekInfo.isEven;
  return true;
}

// ---------- 校历课表 ----------
MODULE_RENDERERS.calendar = async function(container) {
  const scheduleImage = await getSetting('calendarImage');
  const schedule = await getSetting('schedule', []);
  const semesterStart = await getSetting('semesterStart');
  const totalWeeks = await getSetting('totalWeeks', 20);

  // 智能计算教学周
  const wi = await getWeekInfo();
  const weekInfo = wi ? `${wi.label}` : '';
  const weekSub = wi ? `共${wi.totalWeeks}周 · ${wi.inRange ? '进行中' : (wi.week < 1 ? '未开始' : '已结束')}` : '未设置学期开始日期';

  // 下一个法定假日
  const holidays = [
    { name: '国庆节', date: '10-01' }, { name: '元旦', date: '01-01' },
    { name: '春节', date: '01-29' }, { name: '清明节', date: '04-05' },
    { name: '劳动节', date: '05-01' }, { name: '端午节', date: '06-19' },
    { name: '中秋节', date: '09-25' }
  ];
  const now = new Date();
  let nextHoliday = null, minDiff = Infinity;
  holidays.forEach(h => {
    const [m, d] = h.date.split('-').map(Number);
    let hDate = new Date(now.getFullYear(), m - 1, d);
    if (hDate < now) hDate.setFullYear(now.getFullYear() + 1);
    const diff = Math.ceil((hDate - now) / (1000 * 60 * 60 * 24));
    if (diff < minDiff) { minDiff = diff; nextHoliday = { ...h, daysLeft: diff }; }
  });

  const timeSlots = [
    { period: '第1-2节', time: '08:00-09:35' }, { period: '第3-4节', time: '09:50-11:25' },
    { period: '第5-6节', time: '11:40-13:15' }, { period: '第7-8节', time: '14:00-15:35' },
    { period: '第9-10节', time: '15:50-17:25' }, { period: '第11-12节', time: '19:00-20:35' }
  ];
  const days = ['周一','周二','周三','周四','周五','周六','周日'];
  const currentDayIndex = (now.getDay() + 6) % 7;

  // 今日课程（按单双周过滤）
  const todayCourses = schedule
    .filter(s => s.day === currentDayIndex && isCourseThisWeek(s, wi))
    .sort((a, b) => a.slot - b.slot);
  const todayActiveCount = todayCourses.length;

  // 本周课程数（按单双周过滤后的实际数）
  const weekActiveCount = schedule.filter(s => isCourseThisWeek(s, wi)).length;

  container.innerHTML = `
    <div class="stat-grid">
      <div class="stat-card stat-blue">
        <div class="stat-value">${wi ? `第${wi.week}周` : '未设置'}</div>
        <div class="stat-label">${wi ? wi.weekType : '教学周'}</div>
      </div>
      ${nextHoliday ? `<div class="stat-card stat-green">
        <div class="stat-value">${nextHoliday.daysLeft}天</div>
        <div class="stat-label">距${nextHoliday.name}</div>
      </div>` : ''}
      <div class="stat-card stat-orange">
        <div class="stat-value">${todayActiveCount}</div>
        <div class="stat-label">今日课程数</div>
      </div>
      <div class="stat-card stat-red">
        <div class="stat-value">${weekActiveCount}</div>
        <div class="stat-label">本周总课程</div>
      </div>
    </div>

    <div style="font-size:13px;color:var(--text-muted);margin-bottom:12px;padding:8px 12px;background:var(--bg-light);border-radius:6px">
      ${weekSub}
    </div>

    ${todayActiveCount > 0 ? `<div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">📌 今日课程提醒</div>
          <div class="card-subtitle">今天是${days[currentDayIndex]}${wi ? '·' + wi.label : ''} · 共${todayActiveCount}节课</div>
        </div>
      </div>
      <div>
        ${todayCourses.map(c => `<div class="today-course-item">
          <span class="tc-time">${timeSlots[c.slot]?.time || ''}</span>
          <span class="tc-name">${c.course}</span>
          <span class="tc-loc">${c.location || ''}</span>
          ${c.weekType && c.weekType !== 'all' ? `<span class="week-badge ${c.weekType}">${c.weekType === 'odd' ? '单周' : '双周'}</span>` : ''}
        </div>`).join('')}
      </div>
    </div>` : `<div class="card">
      <div class="card-header"><div class="card-title">📌 今日课程提醒</div></div>
      <div class="empty-state" style="padding:30px">
        <div class="empty-icon" style="font-size:32px">🎉</div>
        <div class="empty-text">今天是${days[currentDayIndex]}${wi ? '·' + wi.label : ''}，无课</div>
      </div>
    </div>`}

    <div class="card">
      <div class="card-header">
        <div class="card-title">校历</div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-outline btn-sm" onclick="importCalendarImage()">📅 选择图片</button>
          <button class="btn btn-outline btn-sm" onclick="setSemesterStart()">🗓️ 学期设置</button>
        </div>
      </div>
      ${scheduleImage
        ? `<div class="calendar-image-container"><img src="${scheduleImage}" alt="校历" style="cursor:pointer" onclick="importCalendarImage()"></div>
           <p style="text-align:center;font-size:12px;color:var(--text-muted);margin-top:8px">点击图片可替换 · 也可拖拽新图片到下方区域</p>`
        : `<div class="drop-zone" id="calendarDropZone" onclick="importCalendarImage()"
             ondragover="handleCalendarDragOver(event)" ondragleave="handleCalendarDragLeave(event)" ondrop="handleCalendarDrop(event)">
             <div class="drop-icon">📅</div>
             <div class="drop-text">拖拽校历图片到此处，或点击选择文件</div>
             <div class="drop-hint">支持 JPG / PNG / JPEG / GIF / BMP 格式</div>
           </div>`
      }
      ${scheduleImage ? `<div class="drop-zone" id="calendarDropZone2" style="padding:20px 16px"
           ondragover="handleCalendarDragOver(event)" ondragleave="handleCalendarDragLeave(event)" ondrop="handleCalendarDrop(event)">
           <div class="drop-text" style="margin:0">📁 拖拽新图片到此处可替换校历</div>
         </div>` : ''}
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">个人课表</div>
          <div class="card-subtitle">${wi ? `本周为${wi.label}，单双周课程已智能过滤` : '共' + schedule.length + '门课程'}</div>
        </div>
        <button class="btn btn-outline btn-sm" onclick="editSchedule()">✏️ 编辑课表</button>
      </div>
      ${schedule.length > 0
        ? `<div class="table-wrapper" style="overflow-x:auto">
            <div class="schedule-grid">
              <div class="schedule-cell header">时段</div>
              ${days.map((d, di) => `<div class="schedule-cell header"${di === currentDayIndex ? ' style="background:#2E6EBE"' : ''}>${d}${di === currentDayIndex ? '<br><span style="font-size:9px">今天</span>' : ''}</div>`).join('')}
              ${timeSlots.map((ts, i) => {
                let row = '<div class="schedule-cell time">' + ts.period + '<br><span style="font-size:10px;font-weight:400">' + ts.time + '</span></div>';
                for (let di = 0; di < 7; di++) {
                  const courses = schedule.filter(s => s.day === di && s.slot === i);
                  if (courses.length === 0) {
                    row += '<div class="schedule-cell"></div>';
                  } else {
                    let cellContent = courses.map(c => {
                      const active = isCourseThisWeek(c, wi);
                      const badge = c.weekType && c.weekType !== 'all' ? '<span class="week-badge ' + c.weekType + '">' + (c.weekType === 'odd' ? '单' : '双') + '</span>' : '';
                      return '<div class="' + (active ? '' : 'dimmed') + '">' + c.course + (c.location ? '<br>' + c.location : '') + badge + '</div>';
                    }).join('<hr style="margin:2px;border:none;border-top:1px solid var(--border-color)">');
                    row += '<div class="schedule-cell has-class">' + cellContent + '</div>';
                  }
                }
                return row;
              }).join('')}
            </div>
          </div>`
        : `<div class="empty-state"><div class="empty-icon">📚</div><div class="empty-text">点击「编辑课表」录入个人学期课表</div></div>`
      }
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">已导入文件管理</div>
      </div>
      <div class="file-mgr-item">
        <div class="file-mgr-thumb">${scheduleImage ? `<img src="${scheduleImage}" alt="校历">` : '📅'}</div>
        <div class="file-mgr-info">
          <div class="file-mgr-name">校历图片</div>
          <div class="file-mgr-meta">${scheduleImage ? '已导入 · 点击右侧可替换或删除' : '未导入'}</div>
        </div>
        <div style="display:flex;gap:8px">
          ${scheduleImage ? `<button class="btn btn-sm btn-outline" onclick="importCalendarImage()">替换</button><button class="btn btn-sm btn-danger" onclick="deleteCalendarImage()">删除</button>` : `<button class="btn btn-sm btn-outline" onclick="importCalendarImage()">导入</button>`}
        </div>
      </div>
      <div class="file-mgr-item">
        <div class="file-mgr-thumb">📚</div>
        <div class="file-mgr-info">
          <div class="file-mgr-name">个人课表</div>
          <div class="file-mgr-meta">${schedule.length > 0 ? `已录入 · ${schedule.length} 门课程` : '未录入'}</div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm btn-outline" onclick="editSchedule()">${schedule.length > 0 ? '编辑' : '录入'}</button>
          ${schedule.length > 0 ? `<button class="btn btn-sm btn-danger" onclick="clearSchedule()">清空</button>` : ''}
        </div>
      </div>
      <div class="file-mgr-item">
        <div class="file-mgr-thumb">🗓️</div>
        <div class="file-mgr-info">
          <div class="file-mgr-name">学期信息</div>
          <div class="file-mgr-meta">${semesterStart ? `开始日 ${semesterStart} · ${totalWeeks}周` : '未设置'}</div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm btn-outline" onclick="setSemesterStart()">${semesterStart ? '修改' : '设置'}</button>
          ${semesterStart ? `<button class="btn btn-sm btn-danger" onclick="clearSemesterStart()">删除</button>` : ''}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title">考勤打卡提醒</div>
      </div>
      <div class="reminder-banner" style="margin:0">
        <span class="reminder-icon">⏰</span>
        <span>工作日 8:40 自动提醒打卡（浏览器需保持工作台打开状态）</span>
      </div>
    </div>
  `;
};

function importCalendarImage() {
  const fileInput = document.getElementById('fileInput');
  const originalAccept = fileInput.accept;
  fileInput.accept = 'image/jpeg,image/png,image/gif,image/bmp,.jpg,.jpeg,.png,.gif,.bmp';
  state.fileImportCallback = async (file) => {
    fileInput.accept = originalAccept;
    if (!file.type.startsWith('image/')) {
      showToast('请选择图片文件（JPG/PNG等）', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async (e) => {
      await setSetting('calendarImage', e.target.result);
      showToast('校历图片已上传', 'success');
      navigateTo('calendar');
    };
    reader.readAsDataURL(file);
  };
  fileInput.click();
}

// 拖拽上传校历图片
function handleCalendarDragOver(event) {
  event.preventDefault();
  event.stopPropagation();
  const zone = event.currentTarget;
  zone.classList.add('drag-over');
}

function handleCalendarDragLeave(event) {
  event.preventDefault();
  event.stopPropagation();
  const zone = event.currentTarget;
  zone.classList.remove('drag-over');
}

async function handleCalendarDrop(event) {
  event.preventDefault();
  event.stopPropagation();
  const zone = event.currentTarget;
  zone.classList.remove('drag-over');
  const files = event.dataTransfer.files;
  if (files.length === 0) return;
  const file = files[0];
  if (!file.type.startsWith('image/')) {
    showToast('请拖入图片文件（JPG/PNG等）', 'error');
    return;
  }
  showLoading('正在导入校历图片...');
  const reader = new FileReader();
  reader.onload = async (e) => {
    await setSetting('calendarImage', e.target.result);
    hideLoading();
    showToast('校历图片已上传', 'success');
    navigateTo('calendar');
  };
  reader.onerror = () => {
    hideLoading();
    showToast('图片读取失败', 'error');
  };
  reader.readAsDataURL(file);
}

// 删除校历图片
async function deleteCalendarImage() {
  if (!confirm('确认删除校历图片？删除后需要重新导入。')) return;
  await deleteSetting('calendarImage');
  showToast('校历图片已删除', 'success');
  navigateTo('calendar');
}

// 清空个人课表
async function clearSchedule() {
  if (!confirm('确认清空个人课表？此操作不可撤销。')) return;
  await deleteSetting('schedule');
  showToast('个人课表已清空', 'success');
  navigateTo('calendar');
}

// 删除学期开始日期
async function clearSemesterStart() {
  if (!confirm('确认删除学期开始日期？删除后教学周将无法计算。')) return;
  await deleteSetting('semesterStart');
  showToast('学期开始日期已删除', 'success');
  navigateTo('calendar');
}

async function setSemesterStart() {
  const current = await getSetting('semesterStart', '');
  const totalWeeks = await getSetting('totalWeeks', 20);
  const today = new Date().toISOString().split('T')[0];
  const defaultDate = current || today;

  showModal('学期设置', `
    <p style="font-size:13px;color:var(--text-muted);margin-bottom:16px">
      设置学期开始日期和总教学周数后，系统将自动计算当前教学周次、单双周，并智能过滤课表。
    </p>
    <div class="form-row">
      <div class="input-group">
        <label class="input-label">本学期开始日期 *</label>
        <input type="date" class="input" id="f_semesterStart" value="${defaultDate}">
      </div>
      <div class="input-group">
        <label class="input-label">总教学周数</label>
        <input type="number" class="input" id="f_totalWeeks" value="${totalWeeks}" min="1" max="30" style="width:80px">
      </div>
    </div>
    <div style="background:var(--bg-light);padding:12px;border-radius:8px;font-size:13px;color:var(--text-secondary);margin-top:12px" id="weekPreviewBox">
      设置日期后将显示当前教学周信息
    </div>
  `, `<button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="saveSemesterStart()">保存</button>`);

  // 实时预览
  const dateInput = document.getElementById('f_semesterStart');
  const weeksInput = document.getElementById('f_totalWeeks');
  const updatePreview = () => {
    const start = new Date(dateInput.value);
    const now = new Date();
    const diffDays = Math.floor((now - start) / (1000 * 60 * 60 * 24));
    const week = Math.floor(diffDays / 7) + 1;
    const tw = parseInt(weeksInput.value) || 20;
    const isOdd = week % 2 === 1;
    const box = document.getElementById('weekPreviewBox');
    if (!dateInput.value) { box.textContent = '请选择日期'; return; }
    if (week < 1) {
      box.innerHTML = `距学期开始还有 <span style="color:var(--primary);font-weight:600">${Math.abs(week - 1)}周</span>（学期未开始）`;
    } else if (week > tw) {
      box.innerHTML = `当前为第 <span style="color:var(--warning);font-weight:600">${week}周</span>，已超过设定的${tw}周（学期已结束）`;
    } else {
      box.innerHTML = `当前为第 <span style="color:var(--primary);font-weight:600">${week}周</span> · <span style="color:${isOdd ? 'var(--primary)' : 'var(--success)'};font-weight:600">${isOdd ? '单周' : '双周'}</span>（共${tw}周）`;
    }
  };
  dateInput.addEventListener('change', updatePreview);
  weeksInput.addEventListener('input', updatePreview);
  updatePreview();
}

async function saveSemesterStart() {
  const start = document.getElementById('f_semesterStart').value;
  const weeks = parseInt(document.getElementById('f_totalWeeks').value) || 20;
  if (!start) { showToast('请选择学期开始日期', 'error'); return; }
  await setSetting('semesterStart', start);
  await setSetting('totalWeeks', weeks);
  closeModal();
  showToast(`学期已设置：开始日 ${start}，共 ${weeks} 周`, 'success');
  navigateTo('calendar');
}

const SCHED_TIME_SLOTS = [
  { period: '第1-2节', time: '08:00-09:35' }, { period: '第3-4节', time: '09:50-11:25' },
  { period: '第5-6节', time: '11:40-13:15' }, { period: '第7-8节', time: '14:00-15:35' },
  { period: '第9-10节', time: '15:50-17:25' }, { period: '第11-12节', time: '19:00-20:35' }
];
const SCHED_DAYS = ['周一','周二','周三','周四','周五','周六','周日'];
const SCHED_WEEK_TYPES = [
  { value: 'all', label: '每周' },
  { value: 'odd', label: '单周' },
  { value: 'even', label: '双周' }
];

async function editSchedule() {
  const existing = await getSetting('schedule', []);
  const rows = existing.length > 0 ? existing : [{ day: 0, slot: 0, course: '', location: '', weekType: 'all' }];

  showModal('编辑个人课表', `
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
      <span style="font-size:13px;color:var(--text-muted)">每行一门课：</span>
      <span class="week-badge odd" style="font-size:10px">单周</span><span style="font-size:12px;color:var(--text-muted)">=第1,3,5…周上课</span>
      <span class="week-badge even" style="font-size:10px">双周</span><span style="font-size:12px;color:var(--text-muted)">=第2,4,6…周上课</span>
    </div>
    <div id="scheduleList" style="max-height:400px;overflow-y:auto">
      ${rows.map((s, idx) => renderScheduleRow(s, idx)).join('')}
    </div>
    <button class="btn btn-outline" style="margin-top:8px;width:100%" onclick="addScheduleRow()">＋ 添加一门课程</button>
  `, `<button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="saveSchedule()">保存课表</button>`);
}

function renderScheduleRow(s, idx) {
  return `<div class="sched-edit-row" data-index="${idx}">
    <select class="select sched-day" style="font-size:12px">
      ${SCHED_DAYS.map((d, di) => `<option value="${di}" ${s.day === di ? 'selected' : ''}>${d}</option>`).join('')}
    </select>
    <select class="select sched-slot" style="font-size:12px">
      ${SCHED_TIME_SLOTS.map((ts, ti) => `<option value="${ti}" ${s.slot === ti ? 'selected' : ''}>${ts.period}</option>`).join('')}
    </select>
    <input type="text" class="input sched-course" value="${s.course || ''}" placeholder="课程名称" style="font-size:13px">
    <input type="text" class="input sched-loc" value="${s.location || ''}" placeholder="教室" style="font-size:13px">
    <select class="select sched-wt" style="font-size:12px">
      ${SCHED_WEEK_TYPES.map(wt => `<option value="${wt.value}" ${s.weekType === wt.value || (!s.weekType && wt.value === 'all') ? 'selected' : ''}>${wt.label}</option>`).join('')}
    </select>
    <button class="btn btn-sm btn-danger" onclick="removeScheduleRow(${idx})" style="padding:4px 8px">✕</button>
  </div>`;
}

function addScheduleRow() {
  const list = document.getElementById('scheduleList');
  const idx = list.children.length;
  list.insertAdjacentHTML('beforeend', renderScheduleRow({ day: 0, slot: 0, course: '', location: '', weekType: 'all' }, idx));
}

function removeScheduleRow(idx) {
  const list = document.getElementById('scheduleList');
  const row = list.querySelector(`[data-index="${idx}"]`);
  if (row) row.remove();
  if (list.children.length === 0) addScheduleRow();
}

async function saveSchedule() {
  const rows = document.querySelectorAll('#scheduleList .sched-edit-row');
  const schedule = [];
  rows.forEach(row => {
    const course = row.querySelector('.sched-course').value.trim();
    if (!course) return;
    schedule.push({
      day: parseInt(row.querySelector('.sched-day').value),
      slot: parseInt(row.querySelector('.sched-slot').value),
      course,
      location: row.querySelector('.sched-loc').value.trim(),
      weekType: row.querySelector('.sched-wt').value
    });
  });
  await setSetting('schedule', schedule);
  closeModal();
  showToast(`课表已保存（${schedule.length}门课程）`, 'success');
  navigateTo('calendar');
}

// ---------- 资讯推送 ----------
const NEWS_SOURCES = [
  { category: '思政教育', title: '教育部思想政治工作司', url: 'http://www.moe.gov.cn/s78/A12/', source: '教育部' },
  { category: '思政教育', title: '中国大学生在线', url: 'https://www.univs.cn/', source: '教育部' },
  { category: '思政教育', title: '学习强国', url: 'https://www.xuexi.cn/', source: '中宣部' },
  { category: '学生管理', title: '教育部学生服务与素质发展中心', url: 'http://www.moe.gov.cn/s78/', source: '教育部' },
  { category: '学生管理', title: '全国高校辅导员工作网站', url: 'https://www.gfdx.fudan.edu.cn/', source: '高校思政网' },
  { category: '党建工作', title: '共产党员网', url: 'https://www.12371.cn/', source: '中组部' },
  { category: '党建工作', title: '高校党建在线', url: 'http://www.moe.gov.cn/jyb_sjzl/', source: '教育部' },
  { category: '就业指导', title: '国家大学生就业服务平台', url: 'https://www.ncss.cn/', source: '教育部' },
  { category: '就业指导', title: '中国大学生就业', url: 'https://www.univs.cn/', source: '高校思政网' },
  { category: '政策新规', title: '教育部政策法规', url: 'http://www.moe.gov.cn/s78/A02/', source: '教育部' },
  { category: '政策新规', title: '陕西省教育厅', url: 'http://jyt.shaanxi.gov.cn/', source: '省教育厅' },
  { category: '能力提升', title: '高校辅导员网络学院', url: 'https://www.usors.cn/', source: '教育部' },
  { category: '能力提升', title: '中国高等教育学会辅导员工作研究分会', url: 'https://www.gfdx.fudan.edu.cn/', source: '学工分会' }
];

MODULE_RENDERERS.news = async function(container) {
  const categories = NEWS_CATEGORIES;
  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">辅导员资讯推送</div>
          <div class="card-subtitle" id="newsUpdatedAt">官方渠道精选 · 每日自动更新</div>
        </div>
        <button class="btn btn-outline btn-sm" onclick="loadNewsFeed(true)">🔄 刷新资讯</button>
      </div>
      <div class="tabs" id="newsTabs">
        <button class="tab active" data-cat="全部" onclick="switchNewsTab('全部', this)">全部</button>
        ${categories.map(c => `<button class="tab" data-cat="${escapeHtml(c.key)}" title="${escapeHtml(c.key)}" onclick="switchNewsTab('${escapeHtml(c.key)}', this)">${escapeHtml(c.label)}</button>`).join('')}
      </div>
      <div id="newsContent"><div class="empty-text" style="padding:24px">正在加载资讯…</div></div>
    </div>
    <div class="card">
      <div class="card-header">
        <div class="card-title">📌 常用官方入口（直达栏目页）</div>
      </div>
      <div class="news-source-grid">
        ${NEWS_SOURCES.map(s => `
          <a href="${s.url}" target="_blank" rel="noopener noreferrer" class="news-source-link">
            <span class="news-tag tag-blue">${escapeHtml(s.source)}</span>
            <span>${escapeHtml(s.title)}</span>
            <span style="color:var(--primary)">↗</span>
          </a>
        `).join('')}
      </div>
      <p style="font-size:12px;color:var(--text-muted);line-height:1.7;margin-top:12px">
        说明：上方「资讯推送」依据教育部《普通高等学校辅导员队伍建设规定》（43号令）的辅导员九大职责分类，另设「AI赋能辅导员」专题；由每日自动化任务从官方渠道抓取并筛选，点击标题直接打开原文。分类：思想理论教育和价值引领、党团和班级建设、学风建设、学生日常事务管理、心理健康教育与咨询工作、网络思想政治教育、校园危机事件应对、职业规划与就业创业指导、理论和实践研究、AI赋能辅导员。下方保留官方入口，方便直达栏目页查看更多。
      </p>
    </div>
  `;
  await loadNewsFeed(false);
};

// 资讯分类：教育部《普通高等学校辅导员队伍建设规定》（43号令）九大职责 + AI赋能辅导员
// key 为官方职责全称（与 news-feed.json 的 category 一致），label 为 tab 简称
const NEWS_CATEGORIES = [
  { key: '思想理论教育和价值引领', label: '思想引领' },
  { key: '党团和班级建设', label: '党团班级' },
  { key: '学风建设', label: '学风建设' },
  { key: '学生日常事务管理', label: '日常事务' },
  { key: '心理健康教育与咨询工作', label: '心理健康' },
  { key: '网络思想政治教育', label: '网络思政' },
  { key: '校园危机事件应对', label: '危机应对' },
  { key: '职业规划与就业创业指导', label: '就业指导' },
  { key: '理论和实践研究', label: '理论研究' },
  { key: 'AI赋能辅导员', label: 'AI赋能' }
];

// 分类全称 → 简称（首页标签用；未知分类原样返回）
function newsCatLabel(key) {
  const c = NEWS_CATEGORIES.find(x => x.key === key);
  return c ? c.label : (key || '资讯');
}

// 加载资讯数据（优先读缓存，可强制刷新）
async function loadNewsFeed(force) {
  const content = document.getElementById('newsContent');
  if (!content) return;
  try {
    const cacheBust = force ? '?t=' + Date.now() : '';
    const resp = await fetch('news-feed.json' + cacheBust, { cache: force ? 'no-store' : 'default' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    state.newsFeed = data;
    const upd = document.getElementById('newsUpdatedAt');
    if (upd) upd.textContent = `官方渠道精选 · 更新于 ${data.updatedAt || '—'} · 共 ${(data.items || []).length} 条`;
    // 重新渲染当前激活分类
    const activeBtn = document.querySelector('#newsTabs .tab.active');
    switchNewsTab(activeBtn ? activeBtn.textContent : '全部', activeBtn, false);
    if (force) showToast('资讯已刷新', 'success');
  } catch (e) {
    content.innerHTML = '<div class="empty-text" style="padding:24px">资讯加载失败，请点击「刷新资讯」重试</div>';
    console.error('[News] 加载失败', e);
  }
}

function switchNewsTab(category, btn, skipActive) {
  if (!skipActive) {
    document.querySelectorAll('#newsTabs .tab').forEach(t => t.classList.remove('active'));
    if (btn) btn.classList.add('active');
  }
  const content = document.getElementById('newsContent');
  if (!content) return;
  const all = (state.newsFeed && state.newsFeed.items) || [];
  const items = category === '全部' ? all : all.filter(x => x.category === category);
  if (items.length === 0) {
    content.innerHTML = '<div class="empty-text" style="padding:24px">该分类暂无资讯</div>';
    return;
  }
  // 按日期倒序
  const sorted = items.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  content.innerHTML = sorted.map(item => `
    <div class="news-item">
      <span class="news-tag tag-blue">${escapeHtml(item.source || item.category)}</span>
      <div class="news-content">
        <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">
          <div class="news-title">${escapeHtml(item.title)}</div>
        </a>
        <div class="news-meta">${escapeHtml(item.date || '')}${item.summary ? ' · ' + escapeHtml(item.summary) : ''} · 点击打开原文 →</div>
      </div>
    </div>
  `).join('');
}

// ---------- 系统设置 ----------
MODULE_RENDERERS.settings = async function(container) {
  const studentCount = await dbCount('students');
  const gradeCount = await dbCount('grades');
  const assessmentCount = await dbCount('assessments');

  const cloudReady = isSupabaseReady();
  const syncStatus = cloudReady
    ? (syncState.syncing ? '同步中...' : syncState.lastSync ? '已同步 ' + new Date(syncState.lastSync).toLocaleString('zh-CN') : '未同步')
    : '未配置云端';
  const userEmail = syncState.userEmail || '未登录';

  let cloudCard = '';
  if (cloudReady) {
    cloudCard = `
    <div class="card">
      <div class="card-header"><div class="card-title">云端同步</div></div>
      <div style="font-size:13px;color:var(--text-body);line-height:2;margin-bottom:16px">
        <p>📧 登录邮箱：<strong>${userEmail}</strong></p>
        <p>☁️ 同步状态：<strong>${syncStatus}</strong></p>
        <p>🔄 修改数据后自动同步到云端，换设备登录即可恢复</p>
      </div>
      <button class="btn btn-primary" onclick="manualSync()">立即同步</button>
    </div>`;
  }

  let passwordCard;
  if (cloudReady) {
    passwordCard = `
    <div class="card">
      <div class="card-header"><div class="card-title">修改登录密码</div></div>
      <div style="max-width:400px">
        <div class="input-group" style="margin-bottom:12px">
          <label class="input-label">新密码</label>
          <input type="password" class="input" id="newPassword" placeholder="至少6位">
        </div>
        <div class="input-group" style="margin-bottom:12px">
          <label class="input-label">确认新密码</label>
          <input type="password" class="input" id="newPassword2" placeholder="再次输入新密码">
        </div>
        <button class="btn btn-primary" onclick="changePassword()">修改密码</button>
      </div>
    </div>`;
  } else {
    passwordCard = `
    <div class="card">
      <div class="card-header"><div class="card-title">修改登录密码</div></div>
      <div style="max-width:400px">
        <div class="input-group" style="margin-bottom:12px">
          <label class="input-label">当前密码</label>
          <input type="password" class="input" id="oldPassword" placeholder="请输入当前密码">
        </div>
        <div class="input-group" style="margin-bottom:12px">
          <label class="input-label">新密码</label>
          <input type="password" class="input" id="newPassword" placeholder="至少6位">
        </div>
        <div class="input-group" style="margin-bottom:12px">
          <label class="input-label">确认新密码</label>
          <input type="password" class="input" id="newPassword2" placeholder="再次输入新密码">
        </div>
        <button class="btn btn-primary" onclick="changePassword()">修改密码</button>
      </div>
    </div>`;
  }

  container.innerHTML = `
    <div class="card">
      <div class="card-header"><div class="card-title">数据概览</div></div>
      <div class="stat-grid">
        <div class="stat-card stat-blue"><div class="stat-value">${studentCount}</div><div class="stat-label">学生记录</div></div>
        <div class="stat-card stat-green"><div class="stat-value">${gradeCount}</div><div class="stat-label">成绩记录</div></div>
        <div class="stat-card stat-orange"><div class="stat-value">${assessmentCount}</div><div class="stat-label">综测记录</div></div>
      </div>
    </div>

    ${cloudCard}

    ${passwordCard}

    <div class="card">
      <div class="card-header"><div class="card-title">数据备份与恢复</div></div>
      <p style="font-size:13px;color:var(--text-muted);margin-bottom:16px">
        ${cloudReady ? '云端已开启自动同步。此外也可手动导出备份文件存到网盘作为双重保险。' : '导出数据为备份文件，可保存到百度网盘等云盘。换设备时导入备份文件即可恢复全部数据。'}
      </p>
      <div style="display:flex;gap:12px;flex-wrap:wrap">
        <button class="btn btn-primary" onclick="backupData()">导出数据备份</button>
        <button class="btn btn-outline" onclick="restoreData()">导入数据恢复</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><div class="card-title">隐私与安全</div></div>
      <div style="font-size:13px;color:var(--text-body);line-height:2">
        ${cloudReady ? '<p>🔒 邮箱登录，密码由 Supabase 托管，安全可靠</p>' : ''}
        ${cloudReady ? '<p>🔒 云端数据受行级安全策略保护，仅本人可访问</p>' : ''}
        <p>🔒 姓名自动脱敏显示，联系方式仅显示前3后4位</p>
        <p>🔒 本地数据存储在 IndexedDB，离线可用</p>
        <p>⚠️ 清除浏览器缓存会导致本地数据丢失，云端有备份可恢复</p>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><div class="card-title">使用说明</div></div>
      <div style="font-size:13px;color:var(--text-body);line-height:2">
        ${cloudReady ? '<p><strong>登录：</strong>邮箱+密码登录，数据自动同步到云端</p>' : '<p><strong>首次使用：</strong>设置密码后进入工作台</p>'}
        <p><strong>导入学生：</strong>点击「学生管理」→「导入Excel」，上传包含学号、姓名等信息的Excel表</p>
        <p><strong>导入成绩：</strong>点击「学业成绩」→「导入成绩排名」，上传已算好的排名表（建议含：学号、姓名、班级、学期、加权总分、总排名），系统自动记录并支持趋势/对比分析</p>
        <p><strong>导入综测：</strong>点击「综测管理」→「导入综测Excel」，上传已算好的综测排名表（建议含：学号、姓名、综测总分、排名），上传时选择对应专业与学年；排名按表格导入值记录，支持按专业/学年筛选与趋势对比</p>
        ${cloudReady ? '<p><strong>换设备：</strong>新设备打开网址→邮箱登录→数据自动恢复</p>' : '<p><strong>换设备：</strong>导出备份→网盘→新设备导入恢复</p>'}
      </div>
    </div>
  `;
};

async function changePassword() {
  const newPw = document.getElementById('newPassword').value;
  const newPw2 = document.getElementById('newPassword2').value;

  if (newPw.length < 6) { showToast('新密码至少6位', 'error'); return; }
  if (newPw !== newPw2) { showToast('两次新密码不一致', 'error'); return; }

  if (isSupabaseReady()) {
    try {
      await supabaseChangePassword(newPw);
      showToast('密码修改成功', 'success');
      document.getElementById('newPassword').value = '';
      document.getElementById('newPassword2').value = '';
    } catch (e) {
      showToast(e.message || '密码修改失败', 'error');
    }
  } else {
    const oldPw = document.getElementById('oldPassword').value;
    const storedHash = await getSetting('password');
    if (simpleHash(oldPw) !== storedHash) { showToast('当前密码错误', 'error'); return; }
    await setSetting('password', simpleHash(newPw));
    showToast('密码修改成功', 'success');
    document.getElementById('oldPassword').value = '';
    document.getElementById('newPassword').value = '';
    document.getElementById('newPassword2').value = '';
  }
}

async function backupData() {
  showLoading('正在生成备份文件...');
  const data = await exportAllData();
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `辅导员工作台备份_${formatDate(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
  hideLoading();
  showToast('备份文件已下载，建议保存到百度网盘', 'success');
}

function restoreData() {
  state.fileImportCallback = async (file) => {
    if (!confirm('导入数据将覆盖当前所有数据，确定继续吗？')) return;
    showLoading('正在恢复数据...');
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      await importAllData(data);
      hideLoading();
      showToast('数据恢复成功', 'success');
      state.students = await dbGetAll('students');
      navigateTo('settings');
    } catch (err) {
      hideLoading();
      showToast('恢复失败：文件格式错误', 'error');
    }
  };
  const input = document.getElementById('fileInput');
  input.accept = '.json';
  input.click();
  setTimeout(() => { input.accept = '.xlsx,.xls,.csv'; }, 1000);
}

// ========== 个人精品项目策划台 · 《辅导员说》 ==========
const PROJECT_TABS = [
  { key: 'plan',  label: '📌 本期策划' },
  { key: 'hot',   label: '🔥 热点话题清单' },
  { key: 'bench', label: '📚 对标学习库' },
  { key: 'map',   label: '🗓 全流程选题地图' },
  { key: 'rules', label: '⚙️ 规则与流程' }
];

function safeUrl(u) {
  const s = String(u || '');
  return /^https?:\/\//i.test(s) ? s : '';
}

MODULE_RENDERERS.project = async function(container) {
  container.innerHTML = `
    <div class="card pp-hero" id="ppHero">
      <div class="pp-hero-left">
        <div class="pp-hero-badge">个人精品项目 · 每周一期</div>
        <div class="pp-hero-title">《辅导员说》内容策划台</div>
        <div class="pp-hero-desc" id="ppHeroDesc">正在加载项目数据…</div>
      </div>
      <div class="pp-hero-stats" id="ppHeroStats"></div>
    </div>
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">每周一期 · 选题策划与生产流程</div>
          <div class="card-subtitle" id="ppUpdatedAt">数据来自每周自动热点扫描与策划任务</div>
        </div>
        <div class="card-action-group">
          <button class="btn btn-outline btn-sm" onclick="loadProjectPlan(true)">🔄 刷新策划</button>
          <button class="btn btn-outline btn-sm" onclick="exportProjectCurrentTab()">📤 导出本页表格</button>
        </div>
      </div>
      <div class="tabs" id="ppTabs">
        ${PROJECT_TABS.map((t, i) => `<button class="tab ${i === 0 ? 'active' : ''}" data-key="${t.key}" onclick="switchProjectTab('${t.key}', this)">${t.label}</button>`).join('')}
      </div>
      <div id="ppContent"><div class="empty-text" style="padding:24px">正在加载策划数据…</div></div>
    </div>
  `;
  await loadProjectPlan(false);
};

async function loadProjectPlan(force) {
  const box = document.getElementById('ppContent');
  if (!box) return;
  try {
    // 每周自动化会更新该文件；默认按当天日期破缓存，保证新一期策划当天可见
    const cb = force ? '?t=' + Date.now() : '?d=' + new Date().toISOString().slice(0, 10);
    const resp = await fetch('project-plan.json' + cb, { cache: force ? 'no-store' : 'default' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const d = await resp.json();
    state.projectPlan = d;
    // 项目概览
    const heroDesc = document.getElementById('ppHeroDesc');
    if (heroDesc) heroDesc.textContent = d.project.positioning;
    const hs = document.getElementById('ppHeroStats');
    if (hs) hs.innerHTML = `
      <div class="pp-hero-stat"><b>${d.project.stats.publishedIssues}</b><span>已发布期数</span></div>
      <div class="pp-hero-stat"><b>${d.issueNo}</b><span>本期期号</span></div>
      <div class="pp-hero-stat"><b>${(d.hotTopics || []).length}</b><span>本周热点</span></div>
      <div class="pp-hero-stat"><b>${(d.benchmarks || []).length}</b><span>对标账号/作品</span></div>
    `;
    const upd = document.getElementById('ppUpdatedAt');
    if (upd) upd.textContent = `${d.weekLabel || ''} · 更新于 ${d.updatedAt || '—'} · 受众：${d.project.audience.current}`;
    renderProjectTab(state.projectTab || 'plan');
    if (force) showToast('策划数据已刷新', 'success');
  } catch (e) {
    box.innerHTML = '<div class="empty-text" style="padding:24px">策划数据加载失败，请点击「刷新策划」重试</div>';
    console.error('[ProjectPlan] 加载失败', e);
  }
}

function switchProjectTab(key, btn) {
  state.projectTab = key;
  document.querySelectorAll('#ppTabs .tab').forEach(t => t.classList.toggle('active', t.dataset.key === key));
  renderProjectTab(key);
}

function renderProjectTab(key) {
  const box = document.getElementById('ppContent');
  const d = state.projectPlan;
  if (!box || !d) return;
  const fn = { plan: renderPPPlan, hot: renderPPHot, bench: renderPPBench, map: renderPPMap, rules: renderPPRules }[key];
  box.innerHTML = fn ? fn(d) : '<div class="empty-text" style="padding:24px">暂无内容</div>';
}

function ppPanel(title, inner, extraCls = '') {
  return `<div class="pp-panel ${extraCls}"><h4>${title}</h4>${inner}</div>`;
}

function ppScoreBar(v, name) {
  return `<div class="pp-score-row"><span>${escapeHtml(name)}</span><div class="pp-score-track"><i style="width:${Math.min(100, (Number(v) || 0) / 5 * 100)}%"></i></div><b>${v}</b></div>`;
}

function renderPPPlan(d) {
  const p = d.currentPlan;
  const s = p.scores || {};
  const dims = ['讨论度', '普遍性', '可引导性', '与学院工作相关性'];
  const src = p.topicSource || {};
  return `
    <div class="pp-issue-head">
      <div class="pp-issue-no">第 ${p.issue} 期</div>
      <div class="pp-issue-main">
        <div class="pp-issue-title">${escapeHtml(p.title)}</div>
        <div class="pp-issue-sub">${escapeHtml(p.subtitle || '')}</div>
        <div class="pp-issue-meta">受众：${escapeHtml(p.audience || '')} ｜ 时间节点：${escapeHtml(p.timelineNode || '')}</div>
      </div>
      <div class="pp-issue-badges">
        <span class="pp-form-badge">🎨 主形式：${escapeHtml(p.form)}</span>
        <span class="pp-score-badge">四维度 ${s.total || 0}/${s.max || 20} 分</span>
      </div>
    </div>

    <div class="pp-grid-2">
      ${ppPanel('🎯 三者交叉 · 为什么定这个题', `
        <div class="pp-kv"><b>校历节点</b><span>${escapeHtml(src.calendar || '')}</span></div>
        <div class="pp-kv"><b>当期网络热点</b><span>${escapeHtml(src.online || '')}</span></div>
        <div class="pp-kv"><b>学生实际关切</b><span>${escapeHtml(src.campus || '')}</span></div>
        <div class="pp-cross">交叉结论：${escapeHtml(src.cross || '')}</div>
      `)}
      ${ppPanel('📊 四维度评分', `
        ${dims.map(k => ppScoreBar(s[k] || 0, k)).join('')}
        <div class="pp-note">${escapeHtml(p.scoreNote || '')}</div>
      `, 'pp-panel-score')}
    </div>

    <div class="pp-grid-2">
      ${ppPanel('⏰ 为什么是现在', `<div class="pp-text">${escapeHtml(p.whyNow || '')}</div>`)}
      ${ppPanel('🎨 形式选择与理由', `
        <div class="pp-text">${escapeHtml(p.formReason || '')}</div>
        <div class="pp-alt"><b>备选形式：</b>${escapeHtml(p.altForm || '')}</div>
      `)}
    </div>

    ${ppPanel(`💡 核心建议要点（${(p.keyPoints || []).length} 条，科学可行）`, `
      <ol class="pp-list">${(p.keyPoints || []).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ol>
    `)}

    ${ppPanel('🎬 内容大纲 / 漫画分镜', `
      <div class="table-wrapper"><table class="data-table">
        <thead><tr><th>序号</th><th>场景</th><th>关键一句话</th></tr></thead>
        <tbody>${(p.outline || []).map(o => `<tr><td class="row-seq">${o.no}</td><td>${escapeHtml(o.scene)}</td><td>${escapeHtml(o.line)}</td></tr>`).join('')}</tbody>
      </table></div>
    `)}

    <div class="pp-grid-2">
      ${ppPanel('📚 本期对标借鉴', `<ul class="pp-list">${(p.reference || []).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`)}
      ${ppPanel('🛡 审核与发布口径', `<div class="pp-text">${escapeHtml(p.review || '')}</div>
        <div class="pp-tags">${(p.keywords || []).map(k => `<span class="tag tag-blue">${escapeHtml(k)}</span>`).join('')}</div>`)}
    </div>

    ${ppPanel('🔧 生产流程进度', `
      <div class="pp-flow">${(p.workflowStatus || []).map(w => `
        <div class="pp-flow-step ${w.status}">
          <i></i><span>${escapeHtml(w.step)}</span>
          <em>${w.status === 'done' ? '已完成' : w.status === 'ready' ? '已就绪' : '待办'}${w.note ? ' · ' + escapeHtml(w.note) : ''}</em>
        </div>`).join('')}</div>
    `)}
  `;
}

function renderPPHot(d) {
  const r = d.rules || {};
  const list = d.hotTopics || [];
  return `
    <div class="pp-intro">
      <div class="pp-intro-title">🔥 本周热点话题清单（${list.length} 条）</div>
      <div>${escapeHtml(r.onlineChannels || '')}</div>
      <div>扫描领域：${(r.onlineDomains || []).join('、')} ｜ 定题口径：${escapeHtml(r.crossCheck || '')}</div>
    </div>
    <div class="table-wrapper"><table class="data-table pp-hot-table">
      <thead><tr><th>热点话题</th><th>领域</th><th>渠道</th><th>热度</th><th>日期</th><th>讨论度</th><th>普遍性</th><th>可引导性</th><th>相关性</th><th>决策</th><th>审核口径</th><th>来源</th></tr></thead>
      <tbody>${list.map(t => {
        const s = t.scores || {};
        const sensitive = String(t.review || '').includes('报学院审核');
        return `<tr>
          <td style="min-width:230px;white-space:normal"><b>${escapeHtml(t.topic)}</b></td>
          <td>${escapeHtml(t.domain)}</td><td>${escapeHtml(t.channel)}</td>
          <td><span class="tag ${t.heat === '极高' || t.heat === '高' ? 'tag-red' : 'tag-blue'}">${escapeHtml(t.heat)}</span></td>
          <td>${escapeHtml(t.date)}</td>
          <td>${s['讨论度'] || '-'}</td><td>${s['普遍性'] || '-'}</td><td>${s['可引导性'] || '-'}</td><td>${s['相关性'] || '-'}</td>
          <td style="white-space:normal;min-width:130px">${escapeHtml(t.decision)}</td>
          <td style="white-space:normal;min-width:140px">${sensitive ? `<span class="pp-warn">⚠ ${escapeHtml(t.review)}</span>` : escapeHtml(t.review)}</td>
          <td>${safeUrl(t.evidence) ? `<a href="${escapeHtml(safeUrl(t.evidence))}" target="_blank" rel="noopener noreferrer">原文 ↗</a>` : '—'}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>
    <p class="pp-footnote">说明：口径不清或情绪敏感的热点标注「先报学院审核再跟进」，不直接定题、不抢发。所有来源均为公开网络内容，不含任何学生隐私信息。</p>
  `;
}

function renderPPBench(d) {
  const list = d.benchmarks || [];
  return `
    <div class="pp-intro">
      <div class="pp-intro-title">📚 对标学习库（${list.length} 个账号／作品／方法论）</div>
      <div>每周检索《辅导员说》相关优质推文、辅导员思政公众号与优质辅导员网文，学习借鉴后打造个人优质内容。</div>
    </div>
    <div class="pp-bench-grid">${list.map(b => `
      <div class="pp-bench-card">
        <div class="pp-bench-head">
          <span class="pp-bench-name">${escapeHtml(b.name)}</span>
          <span class="tag tag-blue">${escapeHtml(b.type)}</span>
        </div>
        <div class="pp-bench-owner">${escapeHtml(b.owner || '')}</div>
        <div class="pp-bench-sec"><b>简介</b><p>${escapeHtml(b.intro || '')}</p></div>
        <div class="pp-bench-sec pp-bench-learn"><b>可借鉴</b><p>${escapeHtml(b.learn || '')}</p></div>
        ${safeUrl(b.url) ? `<a class="pp-bench-link" href="${escapeHtml(safeUrl(b.url))}" target="_blank" rel="noopener noreferrer">打开原文 ↗</a>` : '<span class="pp-bench-link pp-bench-todo">待补充核实</span>'}
      </div>`).join('')}</div>
  `;
}

function renderPPMap(d) {
  const list = d.timelineMap || [];
  return `
    <div class="pp-intro">
      <div class="pp-intro-title">🗓 从入学到毕业 · 全流程选题地图</div>
      <div>受众从本科到研究生；选题不能只按大学时间线排，需与当期网络热点、学生实际关切交叉。标「当前年级」的行优先安排。</div>
    </div>
    <div class="table-wrapper"><table class="data-table pp-map-table">
      <thead><tr><th>阶段</th><th>受众</th><th>关键时间节点／议题</th><th>覆盖状态</th><th>建议选题</th></tr></thead>
      <tbody>${list.map(x => {
        const cur = String(x.audience || '').includes('当前年级');
        const covered = String(x.covered || '').startsWith('已覆盖');
        return `<tr class="${cur ? 'pp-cur-row' : ''}">
          <td style="min-width:180px"><b>${escapeHtml(x.stage)}</b>${cur ? '<span class="tag tag-red" style="margin-left:6px">当前年级</span>' : ''}</td>
          <td>${escapeHtml(x.audience)}</td>
          <td style="white-space:normal;min-width:220px">${escapeHtml(x.nodes)}</td>
          <td><span class="tag ${covered ? 'tag-green' : 'tag-blue'}">${escapeHtml(x.covered)}</span></td>
          <td style="white-space:normal;min-width:220px">${escapeHtml(x.suggested)}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>
  `;
}

function renderPPRules(d) {
  const r = d.rules || {};
  return `
    <div class="pp-grid-2">
      ${ppPanel('🏫 校内渠道（仅线下人工参考）', `
        <div class="pp-tags">${(r.campusChannels || []).map(x => `<span class="tag tag-blue">${escapeHtml(x)}</span>`).join('')}</div>
        <div class="pp-note">${escapeHtml(r.campusNote || '')}</div>`)}
      ${ppPanel('🌐 网络渠道（每周固定扫描）', `<div class="pp-text">${escapeHtml(r.onlineChannels || '')}</div>
        <div class="pp-tags">${(r.onlineDomains || []).map(x => `<span class="tag tag-blue">${escapeHtml(x)}</span>`).join('')}</div>`)}
    </div>
    <div class="pp-grid-2">
      ${ppPanel('🔺 筛选规则 · 三者交叉', `<div class="pp-text">${escapeHtml(r.crossCheck || '')}</div>
        <div class="pp-note">${escapeHtml(r.scoring || '')}</div>`)}
      ${ppPanel('📏 四维度定题', (r.dimensions || []).map(x =>
        `<div class="pp-kv"><b>${escapeHtml(x.name)}</b><span>${escapeHtml(x.desc)}</span></div>`).join(''))}
    </div>
    <div class="pp-grid-2">
      ${ppPanel('🛡 审核口径', `<div class="pp-warn-box">${escapeHtml(r.reviewPolicy || '')}</div>
        <div class="pp-note">发布规则：${escapeHtml(r.publishPolicy || '')}</div>`)}
      ${ppPanel('🎨 形式挑选规则', `<div class="pp-text">${escapeHtml(r.formRules || '')}</div>`)}
    </div>
    ${ppPanel('🔧 生产流程（选题环节已加入每周热点扫描动作与「热点话题清单」产出）', `
      <div class="table-wrapper"><table class="data-table">
        <thead><tr><th>环节</th><th>名称</th><th>产出物</th><th>说明</th><th>状态</th></tr></thead>
        <tbody>${(d.workflowSteps || []).map(w => `<tr>
          <td class="row-seq">${w.no}</td><td><b>${escapeHtml(w.name)}</b></td>
          <td style="white-space:normal;min-width:200px">${escapeHtml(w.output)}</td>
          <td style="white-space:normal">${escapeHtml(w.note || '—')}</td><td>${escapeHtml(w.status)}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    `)}
    <p class="pp-footnote">${escapeHtml(d.privacyNote || '')}</p>
  `;
}

function exportProjectCurrentTab() {
  const d = state.projectPlan;
  if (!d) { showToast('策划数据尚未加载', 'error'); return; }
  const key = state.projectTab || 'plan';
  const stamp = d.updatedAt || formatDate(new Date());
  let rows = [], name = '', sheet = 'Sheet1';
  if (key === 'hot') {
    name = `辅导员说_热点话题清单_${stamp}`; sheet = '热点话题清单';
    rows = (d.hotTopics || []).map(t => ({
      '热点话题': t.topic, '领域': t.domain, '渠道': t.channel, '热度': t.heat, '日期': t.date,
      '讨论度': (t.scores || {})['讨论度'], '普遍性': (t.scores || {})['普遍性'],
      '可引导性': (t.scores || {})['可引导性'], '与学院工作相关性': (t.scores || {})['相关性'],
      '决策': t.decision, '审核口径': t.review, '来源': t.evidence
    }));
  } else if (key === 'map') {
    name = `辅导员说_全流程选题地图_${stamp}`; sheet = '选题地图';
    rows = (d.timelineMap || []).map(x => ({ '阶段': x.stage, '受众': x.audience, '关键节点': x.nodes, '覆盖状态': x.covered, '建议选题': x.suggested }));
  } else if (key === 'bench') {
    name = `辅导员说_对标学习库_${stamp}`; sheet = '对标学习库';
    rows = (d.benchmarks || []).map(b => ({ '名称': b.name, '主办/作者': b.owner, '类型': b.type, '简介': b.intro, '可借鉴': b.learn, '链接': b.url }));
  } else if (key === 'rules') {
    name = `辅导员说_生产流程与规则_${stamp}`; sheet = '生产流程';
    rows = (d.workflowSteps || []).map(w => ({ '环节': w.no, '名称': w.name, '产出物': w.output, '说明': w.note || '', '状态': w.status }));
  } else {
    const p = d.currentPlan || {};
    name = `辅导员说_第${p.issue || ''}期策划案_${stamp}`; sheet = '本期策划案';
    rows = [
      { '项目': '期号', '内容': `第 ${p.issue} 期` },
      { '项目': '标题', '内容': p.title }, { '项目': '副标题', '内容': p.subtitle },
      { '项目': '主形式', '内容': p.form }, { '项目': '备选形式', '内容': p.altForm },
      { '项目': '受众', '内容': p.audience }, { '项目': '时间节点', '内容': p.timelineNode },
      { '项目': '四维度总分', '内容': `${(p.scores || {}).total}/${(p.scores || {}).max}` },
      { '项目': '校历节点', '内容': (p.topicSource || {}).calendar },
      { '项目': '当期网络热点', '内容': (p.topicSource || {}).online },
      { '项目': '学生实际关切', '内容': (p.topicSource || {}).campus },
      { '项目': '交叉结论', '内容': (p.topicSource || {}).cross },
      { '项目': '形式选择理由', '内容': p.formReason },
      { '项目': '为什么是现在', '内容': p.whyNow },
      { '项目': '审核口径', '内容': p.review }
    ].concat((p.keyPoints || []).map((x, i) => ({ '项目': `核心建议${i + 1}`, '内容': x })))
     .concat((p.outline || []).map(o => ({ '项目': `分镜${o.no}`, '内容': `${o.scene} ｜ ${o.line}` })))
     .concat((p.reference || []).map((x, i) => ({ '项目': `对标借鉴${i + 1}`, '内容': x })));
  }
  if (!rows.length) { showToast('本页暂无可导出的数据', 'error'); return; }
  exportToExcel(rows, name + '.xlsx', sheet);
  showToast('已导出：' + name + '.xlsx', 'success');
}

// ========== 启动 ==========
init();
