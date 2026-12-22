const LEGACY_STORAGE_KEY = "score_overlay_students_v1";
const WORKSPACE_KEY = "score_overlay_workspace_v2";
const SETTINGS_KEY = "score_overlay_settings_v1";
const MQTT_BROKERS = [
  "wss://broker.emqx.io:8084/mqtt",
  "wss://broker.hivemq.com:8884/mqtt"
];

const COLOR_PRESETS = [
  { key: "emerald", label: "🟢 Ngọc lục bảo", hex: "#10b981" },
  { key: "gold", label: "🟡 Vàng gold", hex: "#f59e0b" },
  { key: "ocean", label: "🔵 Xanh đại dương", hex: "#3b82f6" },
  { key: "cyan", label: "🩵 Xanh ngọc", hex: "#06b6d4" },
  { key: "violet", label: "🟣 Tím", hex: "#8b5cf6" },
  { key: "pink", label: "🩷 Hồng", hex: "#ec4899" },
  { key: "rose", label: "🔴 Đỏ hồng", hex: "#f43f5e" },
  { key: "sunset", label: "🟠 Cam hoàng hôn", hex: "#f97316" }
];

const DEFAULT_SITUATION_COLORS = {
  studentAdd: "emerald",
  groupAdd: "ocean",
  celebrate: "gold",
  subtract: "rose",
  info: "cyan",
  randomPick: "violet"
};

const DEFAULT_QUICK_SCORES = [1, 2, 5, 10, -1];

const DEFAULT_STYLE = "neon-glass";
const TOAST_STYLES = [
  {
    key: "neon-glass",
    name: "✨ Neon Glass (Cũ)",
    shortName: "Neon Glass",
    desc: "Kính tối hiện đại, viền ánh sáng xoay 360°",
    icon: "★"
  },
  {
    key: "champion-crest",
    name: "🏆 Chiến Tướng Hoàng Kim (Mới)",
    shortName: "Chiến Tướng",
    desc: "Khung giáp cắt vát 3 sao, 2 khiên lục giác vương miện & nguyệt quế",
    icon: "♛"
  },
  {
    key: "cyber-ribbon",
    name: "⚡ Cyber Streamer",
    shortName: "Cyber Streamer",
    desc: "Dải băng góc cạnh nghiêng năng động kiểu Esports",
    icon: "⚡"
  },
  {
    key: "royal-trophy",
    name: "👑 Hoàng Gia Vinh Danh",
    shortName: "Hoàng Gia",
    desc: "Khung viền kép kim loại sang trọng & vương miện",
    icon: "♛"
  },
  {
    key: "arcade-pop",
    name: "🎮 Game Show Sôi Động",
    shortName: "Game Show",
    desc: "Nền sáng nổi bật, viền trắng đổ bóng đậm bắt mắt",
    icon: "★"
  },
  {
    key: "floating-pill",
    name: "🫧 Dynamic Capsule",
    shortName: "Capsule",
    desc: "Viên thuốc bo tròn mượt kiểu Dynamic Island",
    icon: "✦"
  }
];

const PORT_NUM = Number(window.location.port || 0);
const IS_SERVED_BY_OVERLAY_PORT =
  window.location.protocol === "http:" && PORT_NUM >= 8765 && PORT_NUM <= 8775;

let localApiBase = IS_SERVED_BY_OVERLAY_PORT ? window.location.origin : "http://localhost:8765";

let workspace = loadWorkspace();
let settings = loadSettings();
let history = [];
let isLocalConnected = false;
let lastStatusData = null;

// Picker modal state
let pickerTargetGroupId = null;
let pickerTempSelectedIds = new Set();

// Seating map modal & drag state
let activeSeatKey = null;
let draggingStudentId = null;
let draggingFromSeatKey = null;

// Random picker roulette state
let isRandomSpinning = false;
let randomSpinTimer = null;

// Search & Voice state
let searchQuery = "";
let voiceSuggestedDelta = null;
let speechRecognition = null;
let isListening = false;

// Real-time Sync & MQTT WebSocket Relay state
const CLIENT_ID = "so_web_" + Math.random().toString(36).slice(2, 10);
let mqttWs = null;
let mqttConnected = false;
let mqttRoom = "";
let mqttBrokerIdx = 0;
let mqttPingTimer = null;
let mqttReconnectTimer = null;
let mqttRxBuffer = new Uint8Array(0);
const mqttPendingQueue = [];
let syncDebounceTimer = null;
let pendingForcePullFromPc = false;
let mqttNeedSyncReqAfterSub = false;

// Read ?room=... from URL if provided
const urlParams = new URLSearchParams(window.location.search);
const urlRoom = (urlParams.get("room") || "").trim();
if (urlRoom) {
  settings.roomCode = urlRoom;
  if (!IS_SERVED_BY_OVERLAY_PORT) {
    pendingForcePullFromPc = true;
    if (settings.transportMode === "auto") {
      settings.transportMode = "online";
    }
  }
  saveSettings();
} else if (IS_SERVED_BY_OVERLAY_PORT && settings.transportMode === "online") {
  // Heal stale 'online' mode when user opens directly from Laptop/LAN ScoreOverlay server
  settings.transportMode = "auto";
  saveSettings();
}

if (window.location.protocol === "https:" && !settings.hostedUrl) {
  settings.hostedUrl = window.location.origin + window.location.pathname;
  saveSettings();
}

// DOM Elements
const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const onlineSetupBanner = document.getElementById("onlineSetupBanner");
const quickRoomForm = document.getElementById("quickRoomForm");
const inpQuickRoom = document.getElementById("inpQuickRoom");
const selPosition = document.getElementById("selPosition");
const selScreen = document.getElementById("selScreen");
const selDuration = document.getElementById("selDuration");
const selScale = document.getElementById("selScale");
const selStyle = document.getElementById("selStyle");
const btnCustomizeModal = document.getElementById("btnCustomizeModal");
const chkSound = document.getElementById("chkSound");

// PWA & Mobile UI Elements
const btnInstallPwa = document.getElementById("btnInstallPwa");
const btnMobileSettingsToggle = document.getElementById("btnMobileSettingsToggle");
const settingsBar = document.getElementById("settingsBar");
const btnMobileComposeToggle = document.getElementById("btnMobileComposeToggle");
const mobileComposeWrap = document.getElementById("mobileComposeWrap");
const mobileBottomNav = document.getElementById("mobileBottomNav");
const btnMobVoice = document.getElementById("btnMobVoice");
const btnMobTheme = document.getElementById("btnMobTheme");
const btnMobConnect = document.getElementById("btnMobConnect");
let deferredInstallPrompt = null;

// Customize Colors & Score Buttons Modal
const customizeModal = document.getElementById("customizeModal");
const btnCloseCustomize = document.getElementById("btnCloseCustomize");
const btnDoneCustomize = document.getElementById("btnDoneCustomize");
const btnResetCustomize = document.getElementById("btnResetCustomize");
const styleGallery = document.getElementById("styleGallery");
const saveThemeForm = document.getElementById("saveThemeForm");
const inpThemePresetName = document.getElementById("inpThemePresetName");
const savedThemesList = document.getElementById("savedThemesList");
const situationColorList = document.getElementById("situationColorList");
const inpCelebrateThreshold = document.getElementById("inpCelebrateThreshold");
const addScoreBtnForm = document.getElementById("addScoreBtnForm");
const inpNewScoreVal = document.getElementById("inpNewScoreVal");
const scoreButtonConfigList = document.getElementById("scoreButtonConfigList");

// Tabs & Main Panel
const tabsList = document.getElementById("tabsList");
const btnAddTab = document.getElementById("btnAddTab");
const btnSyncNow = document.getElementById("btnSyncNow");
const btnExportJson = document.getElementById("btnExportJson");
const btnImportJson = document.getElementById("btnImportJson");
const inpImportFile = document.getElementById("inpImportFile");
const activeTabTitle = document.getElementById("activeTabTitle");
const activeTabTypeBadge = document.getElementById("activeTabTypeBadge");
const viewModeSwitch = document.getElementById("viewModeSwitch");
const btnViewList = document.getElementById("btnViewList");
const btnViewMap = document.getElementById("btnViewMap");
const btnToggleFullscreen = document.getElementById("btnToggleFullscreen");
const btnRandomPick = document.getElementById("btnRandomPick");
const activeCallBanner = document.getElementById("activeCallBanner");
const randomPickerModal = document.getElementById("randomPickerModal");
const randomModalTitle = document.getElementById("randomModalTitle");
const randomProgressPill = document.getElementById("randomProgressPill");
const btnCloseRandomModal = document.getElementById("btnCloseRandomModal");
const chkRandomNoRepeat = document.getElementById("chkRandomNoRepeat");
const chkRandomShowOverlay = document.getElementById("chkRandomShowOverlay");
const selRandomSpinDuration = document.getElementById("selRandomSpinDuration");
const inpRandomSpinCustomSec = document.getElementById("inpRandomSpinCustomSec");
const lblRandomSpinCustomUnit = document.getElementById("lblRandomSpinCustomUnit");
const btnResetRandomPool = document.getElementById("btnResetRandomPool");
const randomStageCard = document.getElementById("randomStageCard");
const randomStageLabel = document.getElementById("randomStageLabel");
const randomPickedName = document.getElementById("randomPickedName");
const randomPickedMeta = document.getElementById("randomPickedMeta");
const randomScoreFeedback = document.getElementById("randomScoreFeedback");
const btnSpinRandom = document.getElementById("btnSpinRandom");
const btnResendCallOverlay = document.getElementById("btnResendCallOverlay");
const randomGradePanel = document.getElementById("randomGradePanel");
const inpRandomReason = document.getElementById("inpRandomReason");
const randomPosScores = document.getElementById("randomPosScores");
const randomNegScores = document.getElementById("randomNegScores");
const randomCalledWrap = document.getElementById("randomCalledWrap");
const randomCalledCount = document.getElementById("randomCalledCount");
const randomCalledChips = document.getElementById("randomCalledChips");
const panelMain = document.querySelector(".panel-main");
const seatMapSection = document.getElementById("seatMapSection");
const seatMapBoard = document.getElementById("seatMapBoard");
const btnAutoSeat = document.getElementById("btnAutoSeat");
const btnFlipTeacherView = document.getElementById("btnFlipTeacherView");
const btnClearSeats = document.getElementById("btnClearSeats");
const selDesksPerCol = document.getElementById("selDesksPerCol");
const selSeatsPerDesk = document.getElementById("selSeatsPerDesk");
const unassignedTray = document.getElementById("unassignedTray");
const unassignedCountLabel = document.getElementById("unassignedCountLabel");
const unassignedChips = document.getElementById("unassignedChips");

// Seat Quick Action Modal
const seatActionModal = document.getElementById("seatActionModal");
const seatModalTitle = document.getElementById("seatModalTitle");
const seatModalSubtitle = document.getElementById("seatModalSubtitle");
const btnCloseSeatModal = document.getElementById("btnCloseSeatModal");
const seatOccupiedBody = document.getElementById("seatOccupiedBody");
const seatStudentScore = document.getElementById("seatStudentScore");
const seatStudentName = document.getElementById("seatStudentName");
const seatQuickScoreBtns = document.getElementById("seatQuickScoreBtns");
const btnSeatSwapStudent = document.getElementById("btnSeatSwapStudent");
const btnSeatRemoveStudent = document.getElementById("btnSeatRemoveStudent");
const seatAssignBody = document.getElementById("seatAssignBody");
const inpSeatAssignSearch = document.getElementById("inpSeatAssignSearch");
const seatAssignList = document.getElementById("seatAssignList");
const seatQuickCreateForm = document.getElementById("seatQuickCreateForm");
const inpSeatNewStudent = document.getElementById("inpSeatNewStudent");
const btnBulkPaste = document.getElementById("btnBulkPaste");
const btnAutoDistribute = document.getElementById("btnAutoDistribute");
const btnRenameTab = document.getElementById("btnRenameTab");
const btnDeleteTab = document.getElementById("btnDeleteTab");
const btnResetScores = document.getElementById("btnResetScores");
const groupSyncBar = document.getElementById("groupSyncBar");
const chkSyncGroupScore = document.getElementById("chkSyncGroupScore");
const addForm = document.getElementById("addForm");
const inpNewName = document.getElementById("inpNewName");
const btnAddItem = document.getElementById("btnAddItem");
const inpReason = document.getElementById("inpReason");
const inpSearch = document.getElementById("inpSearch");
const btnClearSearch = document.getElementById("btnClearSearch");
const btnVoiceSearch = document.getElementById("btnVoiceSearch");
const voiceBtnLabel = document.getElementById("voiceBtnLabel");
const voiceStatusBar = document.getElementById("voiceStatusBar");
const itemList = document.getElementById("itemList");
const leaderboardTitle = document.getElementById("leaderboardTitle");
const leaderboard = document.getElementById("leaderboard");
const totalCountBadge = document.getElementById("totalCountBadge");
const historyList = document.getElementById("historyList");
const btnClearHistory = document.getElementById("btnClearHistory");
const btnTestNotify = document.getElementById("btnTestNotify");

// Create Tab Modal
const createTabModal = document.getElementById("createTabModal");
const btnCloseCreateTab = document.getElementById("btnCloseCreateTab");
const btnCancelCreateTab = document.getElementById("btnCancelCreateTab");
const createTabForm = document.getElementById("createTabForm");
const inpTabName = document.getElementById("inpTabName");
const selTabKind = document.getElementById("selTabKind");

// Member Picker Modal
const memberPickerModal = document.getElementById("memberPickerModal");
const pickerGroupTitle = document.getElementById("pickerGroupTitle");
const btnClosePicker = document.getElementById("btnClosePicker");
const btnCancelPicker = document.getElementById("btnCancelPicker");
const btnSavePicker = document.getElementById("btnSavePicker");
const inpPickerSearch = document.getElementById("inpPickerSearch");
const selSourceStudentTab = document.getElementById("selSourceStudentTab");
const pickerList = document.getElementById("pickerList");
const pickerSelectedCount = document.getElementById("pickerSelectedCount");

// Bulk Paste Modal
const bulkPasteModal = document.getElementById("bulkPasteModal");
const btnCloseBulk = document.getElementById("btnCloseBulk");
const btnCancelBulk = document.getElementById("btnCancelBulk");
const bulkPasteForm = document.getElementById("bulkPasteForm");
const txtBulkNames = document.getElementById("txtBulkNames");

// Custom Announcement Modal
const btnCustomModal = document.getElementById("btnCustomModal");
const customModal = document.getElementById("customModal");
const btnCloseModal = document.getElementById("btnCloseModal");
const btnCancelModal = document.getElementById("btnCancelModal");
const customNotifyForm = document.getElementById("customNotifyForm");

// Connect Phone Modal
const btnConnectModal = document.getElementById("btnConnectModal");
const connectModal = document.getElementById("connectModal");
const btnCloseConnect = document.getElementById("btnCloseConnect");
const inpRoomCode = document.getElementById("inpRoomCode");
const btnSaveRoom = document.getElementById("btnSaveRoom");
const btnCopyRoom = document.getElementById("btnCopyRoom");
const btnRegenRoom = document.getElementById("btnRegenRoom");
const inpHostedUrl = document.getElementById("inpHostedUrl");
const onlineQrWrap = document.getElementById("onlineQrWrap");
const imgOnlineQr = document.getElementById("imgOnlineQr");
const lnkOnlineShare = document.getElementById("lnkOnlineShare");
const btnCopyOnlineLink = document.getElementById("btnCopyOnlineLink");
const lanLinksList = document.getElementById("lanLinksList");
const selTransportMode = document.getElementById("selTransportMode");

const webToast = document.getElementById("webToast");

// ---------- Workspace Data ----------

function makeId(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function createDefaultWorkspace() {
  let initialStudents = [
    { id: "st_1", name: "Nguyễn Văn An", score: 0 },
    { id: "st_2", name: "Trần Thị Bình", score: 0 },
    { id: "st_3", name: "Lê Minh Châu", score: 0 },
    { id: "st_4", name: "Phạm Gia Huy", score: 0 },
    { id: "st_5", name: "Hoàng Thảo Vy", score: 0 },
    { id: "st_6", name: "Võ Đức Khang", score: 0 }
  ];

  // Migrate legacy data if present
  try {
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (Array.isArray(parsed) && parsed.length > 0) {
        initialStudents = parsed.map(x => ({
          id: String(x.id || makeId("st")),
          name: String(x.name || "Học sinh"),
          score: Number(x.score) || 0
        }));
      }
    }
  } catch {}

  return {
    updatedAt: 0,
    activeTabId: "tab_students",
    tabs: [
      {
        id: "tab_students",
        name: "DS Học sinh",
        kind: "students",
        items: initialStudents
      },
      {
        id: "tab_groups",
        name: "Nhóm",
        kind: "groups",
        syncScoreToMembers: false,
        items: [
          { id: "grp_1", name: "Nhóm 1", score: 0, memberIds: [] },
          { id: "grp_2", name: "Nhóm 2", score: 0, memberIds: [] },
          { id: "grp_3", name: "Nhóm 3", score: 0, memberIds: [] },
          { id: "grp_4", name: "Nhóm 4", score: 0, memberIds: [] }
        ]
      }
    ]
  };
}

function loadWorkspace() {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.tabs) && parsed.tabs.length > 0) {
        if (!parsed.tabs.some(t => t.id === parsed.activeTabId)) {
          parsed.activeTabId = parsed.tabs[0].id;
        }
        return parsed;
      }
    }
  } catch {}
  return createDefaultWorkspace();
}

function saveWorkspace(options = { broadcast: true }) {
  workspace.customConfig = {
    quickScores: settings.quickScores,
    celebrateThreshold: settings.celebrateThreshold,
    situationColors: settings.situationColors,
    scoreColors: settings.scoreColors,
    scale: settings.scale,
    style: settings.style,
    activePresetId: settings.activePresetId || "",
    savedThemes: Array.isArray(settings.savedThemes) ? settings.savedThemes : []
  };
  if (options.broadcast !== false) {
    workspace.updatedAt = Date.now();
  }
  localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
  if (options.broadcast !== false) {
    scheduleWorkspaceSync();
  }
}

function getActiveTab() {
  return workspace.tabs.find(t => t.id === workspace.activeTabId) || workspace.tabs[0];
}

function getStudentTabs() {
  return workspace.tabs.filter(t => t.kind === "students");
}

function findStudentById(studentId) {
  for (const tab of getStudentTabs()) {
    const found = tab.items.find(s => s.id === studentId);
    if (found) return { student: found, tab };
  }
  return null;
}

// ---------- Settings ----------

function loadSettings() {
  const defaults = {
    position: "top-right",
    screen: "all",
    duration: 3500,
    sound: true,
    scale: 1.8,
    style: DEFAULT_STYLE,
    activePresetId: "",
    savedThemes: [],
    quickScores: [...DEFAULT_QUICK_SCORES],
    celebrateThreshold: 10,
    situationColors: { ...DEFAULT_SITUATION_COLORS },
    scoreColors: {},
    roomCode: "",
    relayBaseUrl: MQTT_BROKERS[0],
    hostedUrl: "",
    transportMode: "auto"
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...defaults,
        ...parsed,
        style: parsed.style || DEFAULT_STYLE,
        savedThemes: Array.isArray(parsed.savedThemes) ? parsed.savedThemes : [],
        quickScores: Array.isArray(parsed.quickScores) && parsed.quickScores.length > 0 ? parsed.quickScores : defaults.quickScores,
        situationColors: { ...DEFAULT_SITUATION_COLORS, ...(parsed.situationColors || {}) },
        scoreColors: parsed.scoreColors && typeof parsed.scoreColors === "object" ? parsed.scoreColors : {}
      };
    }
  } catch {}
  return defaults;
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function applySettingsToUI() {
  selPosition.value = settings.position;
  selDuration.value = String(settings.duration);
  const scaleStr = String(settings.scale || 1.8);
  if ([...selScale.options].some(o => o.value === scaleStr)) {
    selScale.value = scaleStr;
  } else {
    selScale.value = "1.8";
    settings.scale = 1.8;
  }
  chkSound.checked = Boolean(settings.sound);
  renderStyleSelect();
  selTransportMode.value = settings.transportMode || "auto";
  inpRoomCode.value = settings.roomCode || "";
  inpHostedUrl.value = settings.hostedUrl || "";
  if ([...selScreen.options].some(o => o.value === settings.screen)) {
    selScreen.value = settings.screen;
  }
  updateOnlineSharePreview();
  updateBannerVisibility();
}

function resolveNotificationColor(delta, isGroupTab, isInfo = false) {
  if (isInfo) return settings.situationColors.info || "cyan";

  // 1. Specific color configured for this exact score value (e.g. "+1", "+2", "-1")
  const exactKey = String(delta);
  const specific = settings.scoreColors?.[exactKey];
  if (specific && specific !== "auto") return specific;

  // 2. Per-situation fallback
  if (delta < 0) return settings.situationColors.subtract || "rose";
  if (delta >= Number(settings.celebrateThreshold || 10)) return settings.situationColors.celebrate || "gold";
  if (isGroupTab) return settings.situationColors.groupAdd || "ocean";
  return settings.situationColors.studentAdd || "emerald";
}

// ---------- Connectivity ----------

function shouldUseOnlineMode() {
  if (settings.transportMode === "local") return false;
  if (settings.transportMode === "online") return true;
  if (isLocalConnected || IS_SERVED_BY_OVERLAY_PORT) return false;
  return Boolean(settings.roomCode);
}

function updateBannerVisibility() {
  const needsRoomSetup = !isLocalConnected && !IS_SERVED_BY_OVERLAY_PORT && !settings.roomCode;
  onlineSetupBanner.classList.toggle("hidden", !needsRoomSetup);
}

function updateStatusBadge() {
  if (settings.transportMode === "online" && !IS_SERVED_BY_OVERLAY_PORT) {
    if (settings.roomCode) {
      statusBadge.className = mqttConnected ? "status-badge relay" : "status-badge offline";
      statusText.textContent = mqttConnected
        ? `Trực tuyến • Phòng: ${settings.roomCode}`
        : `Đang kết nối phòng ${settings.roomCode}...`;
    } else {
      statusBadge.className = "status-badge offline";
      statusText.textContent = "Chưa nhập Mã phòng trực tuyến";
    }
    updateBannerVisibility();
    return;
  }

  if (isLocalConnected) {
    statusBadge.className = "status-badge online";
    const screenCount = lastStatusData?.screens?.length || 1;
    const relayOk = lastStatusData?.online?.connected;
    statusText.textContent = relayOk
      ? `Đã kết nối Laptop (${screenCount} MH) + Trực tuyến`
      : `Đã kết nối Laptop (${screenCount} màn hình)`;
  } else if (settings.roomCode) {
    statusBadge.className = mqttConnected ? "status-badge relay" : "status-badge offline";
    statusText.textContent = mqttConnected
      ? `Trực tuyến • Phòng: ${settings.roomCode}`
      : `Đang kết nối phòng ${settings.roomCode}...`;
  } else {
    statusBadge.className = "status-badge offline";
    statusText.textContent = "Chưa kết nối Laptop / Chưa có Mã phòng";
  }

  updateBannerVisibility();
}

async function probeStatusAt(baseUrl, timeoutMs = 1500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/status`, {
      cache: "no-store",
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.ok && data.app === "ScoreOverlay" ? data : null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function checkLocalOverlayStatus() {
  if (window.location.protocol === "https:") {
    isLocalConnected = false;
    if (settings.roomCode && !mqttWs) {
      connectOnlineSyncStream(true);
    }
    updateStatusBadge();
    return;
  }

  let data = await probeStatusAt(localApiBase, 1600);

  // If opened via file:// or Live Server (e.g. port 5500) and 8765 wasn't the port, scan 8765..8770
  if (!data && !IS_SERVED_BY_OVERLAY_PORT) {
    for (let p = 8765; p <= 8770; p++) {
      const candidate = `http://localhost:${p}`;
      if (candidate === localApiBase) continue;
      const hit = await probeStatusAt(candidate, 700);
      if (hit) {
        localApiBase = candidate;
        data = hit;
        break;
      }
    }
  }

  if (data) {
    isLocalConnected = true;
    lastStatusData = data;

    if (data.online?.roomCode) {
      settings.roomCode = data.online.roomCode;
      saveSettings();
      inpRoomCode.value = settings.roomCode;
      btnRegenRoom.classList.remove("hidden");
      updateOnlineSharePreview();
    }

    // Laptop server already maintains the MQTT connection; close duplicate browser WS if local
    if (mqttWs && settings.transportMode !== "online") {
      closeMqttConnection();
    }

    const remoteUpdatedAt = Number(data.workspaceUpdatedAt || 0);
    const localUpdatedAt = Number(workspace.updatedAt || 0);
    if (remoteUpdatedAt > localUpdatedAt) {
      await pullWorkspaceFromLocalServer();
    } else if (localUpdatedAt > remoteUpdatedAt && workspace.tabs.length > 0) {
      pushWorkspaceToLocalServer();
    }

    if (Array.isArray(data.screens)) {
      populateScreenOptions(data.screens);
    }

    renderLanLinks(data.lanUrls || []);
  } else {
    isLocalConnected = false;
    if (settings.roomCode && !mqttWs) {
      connectOnlineSyncStream(true);
    }
  }

  updateStatusBadge();
}

function populateScreenOptions(screens) {
  const current = settings.screen;
  selScreen.innerHTML = `
    <option value="all">Tất cả màn hình (${screens.length})</option>
    <option value="primary">Chỉ màn hình chính</option>
    <option value="secondary">Chỉ màn hình phụ (Máy chiếu)</option>
  `;
  screens.forEach(s => {
    const opt = document.createElement("option");
    opt.value = String(s.index);
    opt.textContent = `${s.name} — ${s.width}x${s.height}`;
    selScreen.appendChild(opt);
  });
  if ([...selScreen.options].some(o => o.value === current)) {
    selScreen.value = current;
  }
}

function renderLanLinks(urls) {
  if (!urls || urls.length === 0) {
    lanLinksList.innerHTML = `<p class="empty-hint">Không tìm thấy IP Wi-Fi LAN (hoặc đang mở từ Internet).</p>`;
    return;
  }

  lanLinksList.innerHTML = urls
    .map(url => {
      const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(url)}`;
      return `
        <div class="lan-item">
          <img src="${qrSrc}" alt="QR LAN" onerror="this.style.display='none'" />
          <div class="qr-info">
            <div class="qr-label">Mở trên điện thoại (cùng Wi-Fi):</div>
            <a href="${url}" target="_blank" rel="noopener" class="share-link">${url}</a>
            <button class="btn btn-secondary btn-sm" type="button" onclick="copyText('${url}')">Sao chép link LAN</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function updateOnlineSharePreview() {
  const room = (settings.roomCode || "").trim();
  const base = (settings.hostedUrl || "").trim();
  if (!room || !base) {
    onlineQrWrap.classList.add("hidden");
    return;
  }

  try {
    const u = new URL(base);
    u.searchParams.set("room", room);
    const finalUrl = u.toString();
    lnkOnlineShare.href = finalUrl;
    lnkOnlineShare.textContent = finalUrl;
    imgOnlineQr.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(finalUrl)}`;
    onlineQrWrap.classList.remove("hidden");
  } catch {
    onlineQrWrap.classList.add("hidden");
  }
}

async function sendOverlayNotification(payload) {
  const fullPayload = {
    ...payload,
    position: settings.position,
    screen: settings.screen,
    duration: Number(settings.duration) || 3500,
    sound: Boolean(settings.sound),
    scale: Number(settings.scale) || 1.8,
    color: payload.color || "auto",
    style: payload.style || settings.style || DEFAULT_STYLE
  };

  if (shouldUseOnlineMode()) {
    const room = (settings.roomCode || "").trim();
    if (!room) {
      if (isLocalConnected) {
        // Fallback to local if available
      } else {
        showWebToast("Vui lòng nhập Mã phòng trực tuyến trước!");
        openConnectModal();
        return;
      }
    } else {
      const sentOnline = sendMqttNotification(room, fullPayload);
      if (sentOnline) {
        showWebToast(`Đã gửi lên Laptop (${fullPayload.name})`);
        return;
      }
      if (!isLocalConnected) {
        showWebToast("Đang kết nối lại máy chủ trực tuyến... Thử lại sau 1 giây!");
        return;
      }
    }
  }

  // Send directly to local / LAN ScoreOverlay server
  try {
    const res = await fetch(`${localApiBase}/api/notify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fullPayload)
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    if (!isLocalConnected) checkLocalOverlayStatus();
  } catch {
    isLocalConnected = false;
    updateStatusBadge();
    const room = (settings.roomCode || "").trim();
    if (room && settings.transportMode !== "local") {
      if (sendMqttNotification(room, fullPayload)) {
        showWebToast(`Đã gửi trực tuyến lên Laptop (${fullPayload.name})`);
        return;
      }
    }
    showWebToast("Chưa kết nối được Laptop — Hãy chạy Start-ScoreOverlay.bat hoặc nhập Mã phòng!");
  }
}

// ---------- Score Logic ----------

function changeScore(itemId, delta, options = {}) {
  const tab = options.tabId
    ? workspace.tabs.find(t => t.id === options.tabId) || getActiveTab()
    : getActiveTab();
  const item = tab.items.find(x => x.id === itemId);
  if (!item || !Number.isFinite(delta) || delta === 0) return;

  item.score = Math.round((item.score + delta) * 100) / 100;
  if (navigator.vibrate) {
    try { navigator.vibrate(15); } catch {}
  }

  // If this is a group tab with sync enabled, also update each member's personal score
  if (tab.kind === "groups" && tab.syncScoreToMembers && Array.isArray(item.memberIds)) {
    item.memberIds.forEach(sid => {
      const found = findStudentById(sid);
      if (found) {
        found.student.score = Math.round((found.student.score + delta) * 100) / 100;
      }
    });
  }

  const reason = options.reasonOverride !== undefined && options.reasonOverride !== null
    ? String(options.reasonOverride).trim()
    : inpReason.value.trim();

  // If grading the currently-called student/group, sync the graded state too
  if (workspace.activeCall && workspace.activeCall.itemId === item.id && workspace.activeCall.tabId === tab.id) {
    workspace.activeCall.status = "scored";
    workspace.activeCall.lastDelta = delta;
    workspace.activeCall.lastReason = reason;
    workspace.activeCall.scoreAtCall = item.score;
  }

  saveWorkspace();

  history.unshift({
    tabName: tab.name,
    name: item.name,
    delta,
    total: item.score,
    reason,
    time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
  });
  if (history.length > 35) history.pop();

  renderAll();

  const isGroupTab = tab.kind === "groups";
  const threshold = Number(settings.celebrateThreshold || 10);
  const type = delta < 0 ? "subtract" : delta >= threshold ? "celebrate" : "add";
  const color = resolveNotificationColor(delta, isGroupTab, false);

  sendOverlayNotification({
    title: isGroupTab
      ? delta < 0
        ? "TRỪ ĐIỂM NHÓM"
        : type === "celebrate"
        ? "NHÓM XUẤT SẮC!"
        : "CỘNG ĐIỂM NHÓM"
      : undefined,
    name: item.name,
    delta,
    total: item.score,
    reason,
    type,
    color
  });
}

// ---------- Rendering ----------

function renderTabsBar() {
  tabsList.innerHTML = "";
  workspace.tabs.forEach(tab => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tab-btn ${tab.id === workspace.activeTabId ? "active" : ""}`;
    const icon = tab.kind === "groups" ? "👥" : "👤";
    btn.innerHTML = `<span>${icon} ${escapeHtml(tab.name)}</span><span class="tab-count">${tab.items.length}</span>`;
    btn.addEventListener("click", () => {
      workspace.activeTabId = tab.id;
      clearSearch(false);
      saveWorkspace();
      renderAll();
    });
    tabsList.appendChild(btn);
  });
}

function ensureSeatMap(tab) {
  if (!tab.seatMap || typeof tab.seatMap !== "object") {
    tab.seatMap = {
      viewMode: "map",
      desksPerCol: 4,
      seatsPerDesk: 2,
      teacherAtBottom: false,
      seats: {}
    };
  }
  if (!tab.seatMap.seats || typeof tab.seatMap.seats !== "object") tab.seatMap.seats = {};
  if (!Number.isFinite(tab.seatMap.desksPerCol) || tab.seatMap.desksPerCol < 1) tab.seatMap.desksPerCol = 4;
  if (!Number.isFinite(tab.seatMap.seatsPerDesk) || tab.seatMap.seatsPerDesk < 1) tab.seatMap.seatsPerDesk = 2;
  if (!tab.seatMap.viewMode) tab.seatMap.viewMode = "map";
  return tab.seatMap;
}

function renderActiveTabHeader() {
  const tab = getActiveTab();
  const isGroupTab = tab.kind === "groups";

  activeTabTitle.textContent = tab.name;
  activeTabTypeBadge.textContent = isGroupTab ? "Nhóm" : "Học sinh";
  leaderboardTitle.textContent = `Bảng xếp hạng — ${tab.name}`;

  viewModeSwitch.classList.toggle("hidden", isGroupTab);
  if (!isGroupTab) {
    const map = ensureSeatMap(tab);
    btnViewList.classList.toggle("active", map.viewMode === "list");
    btnViewMap.classList.toggle("active", map.viewMode === "map");
  }

  btnBulkPaste.classList.toggle("hidden", isGroupTab);
  btnAutoDistribute.classList.toggle("hidden", !isGroupTab);
  btnDeleteTab.classList.toggle("hidden", workspace.tabs.length <= 1);

  groupSyncBar.classList.toggle("hidden", !isGroupTab);
  chkSyncGroupScore.checked = Boolean(tab.syncScoreToMembers);

  inpNewName.placeholder = isGroupTab
    ? "Nhập tên nhóm mới (nhiều nhóm cách nhau bởi dấu phẩy, VD: Nhóm 5, Nhóm 6)..."
    : "Nhập tên học sinh (nhiều tên cách nhau bởi dấu phẩy)...";
  btnAddItem.textContent = isGroupTab ? "+ Tạo nhóm" : "+ Thêm HS";
}

function renderItems() {
  const tab = getActiveTab();
  const isGroupTab = tab.kind === "groups";
  const query = searchQuery.trim();
  btnClearSearch.classList.toggle("hidden", !query);

  let displayItems = tab.items;
  let isSearching = false;

  if (query) {
    isSearching = true;
    const scored = tab.items
      .map(item => ({ item, score: scoreVietnameseMatch(item.name, query) }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score);
    displayItems = scored.map(x => x.item);
  }

  totalCountBadge.textContent = isSearching
    ? `${displayItems.length}/${tab.items.length} khớp`
    : `${tab.items.length} ${isGroupTab ? "nhóm" : "HS"}`;

  updateVoiceQuickActionBanner(displayItems);

  // If this is a student tab in Classroom Seating Map mode, render the 4-column seating map
  if (!isGroupTab && ensureSeatMap(tab).viewMode === "map") {
    itemList.classList.add("hidden");
    seatMapSection.classList.remove("hidden");
    renderSeatMap(tab, isSearching ? new Set(displayItems.map(x => x.id)) : null);
    return;
  }

  seatMapSection.classList.add("hidden");
  itemList.classList.remove("hidden");

  if (tab.items.length === 0) {
    itemList.innerHTML = `<p class="empty-hint">${
      isGroupTab
        ? "Chưa có nhóm nào. Hãy nhập tên nhóm ở ô phía trên để tạo!"
        : "Chưa có học sinh nào. Hãy nhập tên hoặc bấm 'Dán nhiều tên'!"
    }</p>`;
    return;
  }

  if (displayItems.length === 0) {
    itemList.innerHTML = `<p class="empty-hint">Không tìm thấy "${escapeHtml(query)}" trong tab "${escapeHtml(tab.name)}". Bấm ✕ để xem lại toàn bộ danh sách.</p>`;
    return;
  }

  itemList.innerHTML = "";
  const activeCall = workspace.activeCall;
  displayItems.forEach((item, idx) => {
    const card = document.createElement("div");
    const topClass = isSearching && idx === 0 ? " top-match" : "";
    const calledClass =
      activeCall &&
      activeCall.status === "waiting" &&
      activeCall.tabId === tab.id &&
      activeCall.itemId === item.id
        ? " called-now"
        : "";
    card.className = (isGroupTab ? "student-card group-card" : "student-card") + topClass + calledClass;

    const renderedName = isSearching ? highlightVietnameseMatch(item.name, query) : escapeHtml(item.name);

    const scoreButtonsHtml = settings.quickScores
      .map(val => {
        const cls = val > 0 ? "add" : "sub";
        const label = val > 0 ? `+${val}` : `${val}`;
        const title = val > 0 ? `Cộng ${val} điểm` : `Trừ ${Math.abs(val)} điểm`;
        return `<button class="btn-score ${cls}" data-delta="${val}" title="${title}">${label}</button>`;
      })
      .join("");

    const topHtml = `
      <div class="${isGroupTab ? "group-card-top" : "student-info-wrap"}" style="${isGroupTab ? "" : "display:contents"}">
        <div class="student-info">
          <div class="student-score">${item.score}</div>
          <div class="name-with-edit">
            <div class="student-name">${renderedName}</div>
            <button class="btn-icon-mini" data-rename="true" title="Đổi tên">✏️</button>
          </div>
        </div>
        <div class="score-actions">
          ${scoreButtonsHtml}
          <button class="btn-score custom" data-custom="true" title="Nhập số điểm tùy chỉnh">±</button>
          <button class="btn-delete" data-delete="true" title="Xóa">✕</button>
        </div>
      </div>
    `;

    card.innerHTML = topHtml;

    if (isGroupTab) {
      const membersRow = document.createElement("div");
      membersRow.className = "group-members-row";

      const memberIds = Array.isArray(item.memberIds) ? item.memberIds : [];
      const validMembers = memberIds
        .map(sid => ({ sid, found: findStudentById(sid) }))
        .filter(x => x.found !== null);

      // Clean up deleted students silently if needed
      if (validMembers.length !== memberIds.length) {
        item.memberIds = validMembers.map(x => x.sid);
        saveWorkspace();
      }

      if (validMembers.length === 0) {
        const hint = document.createElement("span");
        hint.className = "members-empty-hint";
        hint.textContent = "Chưa có thành viên";
        membersRow.appendChild(hint);
      } else {
        validMembers.forEach(({ sid, found }) => {
          const chip = document.createElement("span");
          chip.className = "member-chip";
          chip.innerHTML = `<span>${escapeHtml(found.student.name)}</span><button type="button" title="Gỡ khỏi nhóm">×</button>`;
          chip.querySelector("button").addEventListener("click", () => {
            item.memberIds = item.memberIds.filter(id => id !== sid);
            saveWorkspace();
            renderItems();
          });
          membersRow.appendChild(chip);
        });
      }

      const btnAddMember = document.createElement("button");
      btnAddMember.type = "button";
      btnAddMember.className = "btn-add-member";
      btnAddMember.textContent = "+ Thêm HS";
      btnAddMember.addEventListener("click", () => openMemberPicker(item.id));
      membersRow.appendChild(btnAddMember);

      card.appendChild(membersRow);
    }

    // Bind actions
    card.querySelectorAll("[data-delta]").forEach(btn => {
      btn.addEventListener("click", () => {
        changeScore(item.id, Number(btn.getAttribute("data-delta")));
      });
    });

    card.querySelector("[data-custom]").addEventListener("click", () => {
      const input = prompt(`Nhập số điểm cộng/trừ cho "${item.name}" (VD: 2, 15, hoặc -5):`, "2");
      if (input === null) return;
      const val = Number(input.trim().replace(",", "."));
      if (!Number.isFinite(val) || val === 0) {
        showWebToast("Vui lòng nhập một số khác 0.");
        return;
      }
      changeScore(item.id, val);
    });

    card.querySelector("[data-rename]").addEventListener("click", () => {
      const nextName = prompt("Đổi tên:", item.name);
      if (nextName === null) return;
      const trimmed = nextName.trim();
      if (!trimmed) return;
      item.name = trimmed;
      saveWorkspace();
      renderAll();
    });

    card.querySelector("[data-delete]").addEventListener("click", () => {
      if (!confirm(`Xóa "${item.name}" khỏi tab "${tab.name}"?`)) return;
      tab.items = tab.items.filter(x => x.id !== item.id);
      saveWorkspace();
      renderAll();
    });

    itemList.appendChild(card);
  });
}

function renderLeaderboard() {
  const tab = getActiveTab();
  const sorted = [...tab.items].sort((a, b) => b.score - a.score);
  if (sorted.length === 0) {
    leaderboard.innerHTML = `<p class="empty-hint">Trống</p>`;
    return;
  }

  const medals = ["🥇", "🥈", "🥉"];
  leaderboard.innerHTML = sorted
    .map((s, idx) => {
      const rank = idx < 3 ? medals[idx] : `#${idx + 1}`;
      return `
        <div class="lb-row">
          <div class="lb-left">
            <span class="lb-rank">${rank}</span>
            <span>${escapeHtml(s.name)}</span>
          </div>
          <span class="lb-pts">${s.score} đ</span>
        </div>
      `;
    })
    .join("");
}

function renderHistory() {
  if (history.length === 0) {
    historyList.innerHTML = `<p class="empty-hint">Chưa có thao tác cộng điểm nào.</p>`;
    return;
  }

  historyList.innerHTML = history
    .map(item => {
      const cls = item.delta > 0 ? "pos" : "neg";
      const sign = item.delta > 0 ? "+" : "";
      const reasonPart = item.reason ? ` — ${escapeHtml(item.reason)}` : "";
      return `
        <div class="history-item">
          <div>
            <strong>${escapeHtml(item.name)}</strong>
            <span class="history-delta ${cls}">${sign}${item.delta}</span>
            <span class="history-time">(Tổng: ${item.total}${reasonPart})</span>
          </div>
          <span class="history-time">${item.time}</span>
        </div>
      `;
    })
    .join("");
}

function renderAll() {
  renderTabsBar();
  renderActiveTabHeader();
  renderActiveCallBanner();
  renderItems();
  renderLeaderboard();
  renderHistory();
  if (randomPickerModal && !randomPickerModal.classList.contains("hidden") && !isRandomSpinning) {
    renderRandomPickerModal();
  }
}

// ---------- Member Picker Modal ----------

function openMemberPicker(groupId) {
  const tab = getActiveTab();
  if (tab.kind !== "groups") return;
  const group = tab.items.find(g => g.id === groupId);
  if (!group) return;

  const studentTabs = getStudentTabs();
  if (studentTabs.length === 0) {
    showWebToast("Hãy tạo ít nhất 1 tab Danh sách Học sinh trước!");
    return;
  }

  pickerTargetGroupId = groupId;
  pickerTempSelectedIds = new Set(Array.isArray(group.memberIds) ? group.memberIds : []);
  pickerGroupTitle.textContent = `Thêm học sinh vào "${group.name}"`;
  inpPickerSearch.value = "";

  selSourceStudentTab.innerHTML = studentTabs
    .map(t => `<option value="${t.id}">${escapeHtml(t.name)} (${t.items.length} HS)</option>`)
    .join("");

  renderPickerList();
  memberPickerModal.classList.remove("hidden");
  inpPickerSearch.focus();
}

function renderPickerList() {
  const tab = getActiveTab();
  const sourceTab = workspace.tabs.find(t => t.id === selSourceStudentTab.value) || getStudentTabs()[0];
  if (!sourceTab) return;

  const query = inpPickerSearch.value.trim().toLowerCase();
  const filtered = sourceTab.items.filter(s => !query || s.name.toLowerCase().includes(query));

  pickerSelectedCount.textContent = `Đã chọn: ${pickerTempSelectedIds.size}`;

  if (filtered.length === 0) {
    pickerList.innerHTML = `<p class="empty-hint">Không có học sinh nào phù hợp.</p>`;
    return;
  }

  // Map each student to other groups in the same tab so teacher sees who's already assigned
  const otherGroupMap = new Map();
  if (tab.kind === "groups") {
    tab.items.forEach(g => {
      if (g.id === pickerTargetGroupId) return;
      (g.memberIds || []).forEach(sid => otherGroupMap.set(sid, g.name));
    });
  }

  pickerList.innerHTML = "";
  filtered.forEach(s => {
    const isChecked = pickerTempSelectedIds.has(s.id);
    const otherGroupName = otherGroupMap.get(s.id);

    const row = document.createElement("label");
    row.className = `picker-item ${isChecked ? "selected" : ""}`;
    row.innerHTML = `
      <div class="picker-item-left">
        <input type="checkbox" ${isChecked ? "checked" : ""} />
        <span>${escapeHtml(s.name)}</span>
      </div>
      ${otherGroupName ? `<span class="picker-tag-other">Đang ở: ${escapeHtml(otherGroupName)}</span>` : ""}
    `;

    const cb = row.querySelector("input");
    cb.addEventListener("change", () => {
      if (cb.checked) {
        pickerTempSelectedIds.add(s.id);
        row.classList.add("selected");
      } else {
        pickerTempSelectedIds.delete(s.id);
        row.classList.remove("selected");
      }
      pickerSelectedCount.textContent = `Đã chọn: ${pickerTempSelectedIds.size}`;
    });

    pickerList.appendChild(row);
  });
}

function closeMemberPicker() {
  memberPickerModal.classList.add("hidden");
  pickerTargetGroupId = null;
}

// ---------- Helpers ----------

let toastTimer = null;
function showWebToast(msg) {
  webToast.textContent = msg;
  webToast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => webToast.classList.add("hidden"), 2800);
}

window.copyText = async function (text) {
  try {
    await navigator.clipboard.writeText(text);
    showWebToast("Đã sao chép!");
  } catch {
    prompt("Sao chép đường dẫn sau:", text);
  }
};

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function openConnectModal() {
  inpRoomCode.value = settings.roomCode || "";
  inpHostedUrl.value = settings.hostedUrl || "";
  selTransportMode.value = settings.transportMode || "auto";
  updateOnlineSharePreview();
  connectModal.classList.remove("hidden");
}

function closeConnectModal() {
  connectModal.classList.add("hidden");
}

// ---------- Event Listeners ----------

// Tabs
btnAddTab.addEventListener("click", () => {
  inpTabName.value = "";
  selTabKind.value = "students";
  createTabModal.classList.remove("hidden");
  inpTabName.focus();
});

function closeCreateTabModal() {
  createTabModal.classList.add("hidden");
}
btnCloseCreateTab.addEventListener("click", closeCreateTabModal);
btnCancelCreateTab.addEventListener("click", closeCreateTabModal);
createTabModal.addEventListener("click", e => {
  if (e.target === createTabModal) closeCreateTabModal();
});

createTabForm.addEventListener("submit", e => {
  e.preventDefault();
  const name = inpTabName.value.trim();
  const kind = selTabKind.value === "groups" ? "groups" : "students";
  if (!name) return;

  const newTab = {
    id: makeId("tab"),
    name,
    kind,
    syncScoreToMembers: false,
    items:
      kind === "groups"
        ? [
            { id: makeId("grp"), name: "Nhóm 1", score: 0, memberIds: [] },
            { id: makeId("grp"), name: "Nhóm 2", score: 0, memberIds: [] }
          ]
        : []
  };

  workspace.tabs.push(newTab);
  workspace.activeTabId = newTab.id;
  saveWorkspace();
  renderAll();
  closeCreateTabModal();
  showWebToast(`Đã tạo tab "${name}"`);
});

btnRenameTab.addEventListener("click", () => {
  const tab = getActiveTab();
  const next = prompt("Nhập tên mới cho Tab:", tab.name);
  if (next === null) return;
  const trimmed = next.trim();
  if (!trimmed) return;
  tab.name = trimmed;
  saveWorkspace();
  renderAll();
});

btnDeleteTab.addEventListener("click", () => {
  if (workspace.tabs.length <= 1) return;
  const tab = getActiveTab();
  if (!confirm(`Xóa tab "${tab.name}" cùng toàn bộ dữ liệu bên trong?`)) return;
  workspace.tabs = workspace.tabs.filter(t => t.id !== tab.id);
  workspace.activeTabId = workspace.tabs[0].id;
  saveWorkspace();
  renderAll();
});

chkSyncGroupScore.addEventListener("change", () => {
  const tab = getActiveTab();
  if (tab.kind === "groups") {
    tab.syncScoreToMembers = chkSyncGroupScore.checked;
    saveWorkspace();
  }
});

// Auto distribute students into groups evenly
btnAutoDistribute.addEventListener("click", () => {
  const tab = getActiveTab();
  if (tab.kind !== "groups") return;
  if (tab.items.length === 0) {
    showWebToast("Hãy tạo ít nhất 1 nhóm trước!");
    return;
  }

  const studentTabs = getStudentTabs();
  const sourceTab = studentTabs[0];
  if (!sourceTab || sourceTab.items.length === 0) {
    showWebToast("Chưa có học sinh nào trong DS Học sinh để chia!");
    return;
  }

  if (!confirm(`Chia đều ${sourceTab.items.length} học sinh từ "${sourceTab.name}" vào ${tab.items.length} nhóm hiện tại?`)) {
    return;
  }

  tab.items.forEach(g => (g.memberIds = []));
  const shuffled = [...sourceTab.items].sort(() => Math.random() - 0.5);
  shuffled.forEach((st, idx) => {
    const group = tab.items[idx % tab.items.length];
    group.memberIds.push(st.id);
  });

  saveWorkspace();
  renderAll();
  showWebToast(`Đã chia đều ${shuffled.length} học sinh vào ${tab.items.length} nhóm!`);
});

// Member picker events
btnClosePicker.addEventListener("click", closeMemberPicker);
btnCancelPicker.addEventListener("click", closeMemberPicker);
memberPickerModal.addEventListener("click", e => {
  if (e.target === memberPickerModal) closeMemberPicker();
});
inpPickerSearch.addEventListener("input", renderPickerList);
selSourceStudentTab.addEventListener("change", renderPickerList);

btnSavePicker.addEventListener("click", () => {
  const tab = getActiveTab();
  const group = tab.items.find(g => g.id === pickerTargetGroupId);
  if (group) {
    group.memberIds = [...pickerTempSelectedIds];
    saveWorkspace();
    renderAll();
    showWebToast(`Đã cập nhật ${group.memberIds.length} thành viên cho "${group.name}"`);
  }
  closeMemberPicker();
});

// Bulk paste students modal
btnBulkPaste.addEventListener("click", () => {
  txtBulkNames.value = "";
  bulkPasteModal.classList.remove("hidden");
  txtBulkNames.focus();
});

function closeBulkModal() {
  bulkPasteModal.classList.add("hidden");
}
btnCloseBulk.addEventListener("click", closeBulkModal);
btnCancelBulk.addEventListener("click", closeBulkModal);
bulkPasteModal.addEventListener("click", e => {
  if (e.target === bulkPasteModal) closeBulkModal();
});

bulkPasteForm.addEventListener("submit", e => {
  e.preventDefault();
  const tab = getActiveTab();
  const lines = txtBulkNames.value
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return;

  lines.forEach(name => {
    tab.items.push({ id: makeId("st"), name, score: 0 });
  });

  saveWorkspace();
  renderAll();
  closeBulkModal();
  showWebToast(`Đã thêm ${lines.length} học sinh!`);
});

// Add single / comma-separated item
addForm.addEventListener("submit", e => {
  e.preventDefault();
  const raw = inpNewName.value.trim();
  if (!raw) return;

  const tab = getActiveTab();
  const isGroupTab = tab.kind === "groups";
  const names = raw.split(",").map(n => n.trim()).filter(Boolean);

  names.forEach(name => {
    if (isGroupTab) {
      tab.items.push({ id: makeId("grp"), name, score: 0, memberIds: [] });
    } else {
      tab.items.push({ id: makeId("st"), name, score: 0 });
    }
  });

  inpNewName.value = "";
  saveWorkspace();
  renderAll();
});

// Reason tags
document.querySelectorAll(".reason-tags .tag").forEach(btn => {
  btn.addEventListener("click", () => {
    inpReason.value = btn.getAttribute("data-reason") || "";
  });
});

// Overlay display settings
[selPosition, selScreen, selDuration, chkSound, selScale].forEach(el => {
  el.addEventListener("change", () => {
    settings.position = selPosition.value;
    settings.screen = selScreen.value;
    settings.duration = Number(selDuration.value);
    settings.sound = chkSound.checked;
    settings.scale = Number(selScale.value);
    saveSettings();
    saveWorkspace();
  });
});

selStyle.addEventListener("change", () => {
  const val = selStyle.value;
  if (val.startsWith("preset:")) {
    const presetId = val.slice(7);
    applySavedThemePreset(presetId, true);
  } else {
    settings.style = val || DEFAULT_STYLE;
    settings.activePresetId = "";
    saveSettings();
    saveWorkspace();
    const stInfo = TOAST_STYLES.find(s => s.key === settings.style);
    if (stInfo) showWebToast(`Đã chọn kiểu: ${stInfo.name}`);
  }
});

// ---------- Style Picker, Saved Themes & Customize Modal ----------

function renderStyleSelect() {
  if (!selStyle) return;
  const saved = Array.isArray(settings.savedThemes) ? settings.savedThemes : [];

  let html = `<optgroup label="Mẫu có sẵn">`;
  html += TOAST_STYLES.map(
    st => `<option value="${st.key}">${st.name}</option>`
  ).join("");
  html += `</optgroup>`;

  if (saved.length > 0) {
    html += `<optgroup label="Giao diện đã lưu">`;
    html += saved.map(
      p => `<option value="preset:${escapeHtml(p.id)}">💾 ${escapeHtml(p.name)}</option>`
    ).join("");
    html += `</optgroup>`;
  }

  selStyle.innerHTML = html;

  const targetVal = settings.activePresetId && saved.some(p => p.id === settings.activePresetId)
    ? `preset:${settings.activePresetId}`
    : (settings.style || DEFAULT_STYLE);

  if ([...selStyle.options].some(o => o.value === targetVal)) {
    selStyle.value = targetVal;
  } else {
    selStyle.value = DEFAULT_STYLE;
  }
}

function renderStyleGallery() {
  if (!styleGallery) return;
  styleGallery.innerHTML = "";

  TOAST_STYLES.forEach(st => {
    const isActive = (settings.style || DEFAULT_STYLE) === st.key;
    const card = document.createElement("div");
    card.className = `style-card ${isActive ? "active" : ""}`;
    card.innerHTML = `
      <div class="style-thumb thumb-${st.key}">
        <span>${st.icon} Minh Anh</span>
        <span>+10</span>
      </div>
      <div class="style-card-title">${st.name}</div>
      <div class="style-card-desc">${st.desc}</div>
      <div class="style-card-actions">
        <span class="style-active-tag">${isActive ? "✓ Đang chọn" : ""}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-preview-style="${st.key}">Thử</button>
      </div>
    `;

    card.addEventListener("click", e => {
      if (e.target.closest("[data-preview-style]")) return;
      settings.style = st.key;
      settings.activePresetId = "";
      saveSettings();
      saveWorkspace();
      renderStyleSelect();
      renderStyleGallery();
      renderSavedThemesList();
      showWebToast(`Đã chọn kiểu: ${st.name}`);
    });

    card.querySelector("[data-preview-style]").addEventListener("click", e => {
      e.stopPropagation();
      const threshold = Number(settings.celebrateThreshold || 10);
      sendOverlayNotification({
        title: st.shortName.toUpperCase(),
        name: "Hoàng Ngọc Minh Anh",
        delta: threshold,
        total: 50,
        reason: `Xem thử kiểu ${st.shortName}`,
        type: "celebrate",
        color: resolveNotificationColor(threshold, false, false),
        style: st.key
      });
    });

    styleGallery.appendChild(card);
  });
}

function applySavedThemePreset(presetId, previewOnScreen = false) {
  const saved = Array.isArray(settings.savedThemes) ? settings.savedThemes : [];
  const preset = saved.find(p => p.id === presetId);
  if (!preset) return;

  settings.activePresetId = preset.id;
  settings.style = preset.style || DEFAULT_STYLE;
  if (Number.isFinite(Number(preset.scale)) && Number(preset.scale) >= 0.6) settings.scale = Number(preset.scale);
  if (preset.position) settings.position = preset.position;
  if (Number.isFinite(Number(preset.duration)) && Number(preset.duration) >= 1000) settings.duration = Number(preset.duration);
  if (Number.isFinite(Number(preset.celebrateThreshold)) && Number(preset.celebrateThreshold) > 0) {
    settings.celebrateThreshold = Number(preset.celebrateThreshold);
  }
  if (preset.situationColors) {
    settings.situationColors = { ...DEFAULT_SITUATION_COLORS, ...preset.situationColors };
  }
  if (preset.scoreColors && typeof preset.scoreColors === "object") {
    settings.scoreColors = { ...preset.scoreColors };
  }
  if (Array.isArray(preset.quickScores) && preset.quickScores.length > 0) {
    settings.quickScores = [...preset.quickScores];
  }

  saveSettings();
  applySettingsToUI();
  saveWorkspace();
  renderAll();
  if (!customizeModal.classList.contains("hidden")) {
    renderCustomizeModal();
  }
  showWebToast(`Đã áp dụng giao diện "${preset.name}"`);

  if (previewOnScreen) {
    const threshold = Number(settings.celebrateThreshold || 10);
    sendOverlayNotification({
      title: preset.name.toUpperCase(),
      name: "Hoàng Ngọc Minh Anh",
      delta: threshold,
      total: 50,
      reason: "Áp dụng giao diện đã lưu",
      type: "celebrate",
      color: resolveNotificationColor(threshold, false, false),
      style: settings.style
    });
  }
}

function renderSavedThemesList() {
  if (!savedThemesList) return;
  const saved = Array.isArray(settings.savedThemes) ? settings.savedThemes : [];

  if (saved.length === 0) {
    savedThemesList.innerHTML = `<p class="empty-hint">Chưa có giao diện nào được lưu. Đặt tên ở trên rồi bấm "Lưu giao diện hiện tại"!</p>`;
    return;
  }

  savedThemesList.innerHTML = "";
  saved.forEach(preset => {
    const isActive = settings.activePresetId === preset.id;
    const styleMeta = TOAST_STYLES.find(s => s.key === preset.style);
    const styleLabel = styleMeta ? styleMeta.shortName : (preset.style || "Neon Glass");

    const row = document.createElement("div");
    row.className = `saved-theme-item ${isActive ? "active" : ""}`;
    row.innerHTML = `
      <div class="saved-theme-meta">
        <span class="saved-theme-name">💾 ${escapeHtml(preset.name)} ${isActive ? '<span class="style-active-tag">(Đang dùng)</span>' : ""}</span>
        <span class="saved-theme-sub">Kiểu: ${escapeHtml(styleLabel)} • Cỡ: ×${preset.scale || 1.8} • Nút: ${(preset.quickScores || []).map(v => (v > 0 ? "+" + v : v)).join(", ")}</span>
      </div>
      <div class="inline-row">
        <button type="button" class="btn btn-primary btn-sm" data-apply-preset="true">Áp dụng</button>
        <button type="button" class="btn btn-ghost btn-sm" data-try-preset="true">Thử</button>
        <button type="button" class="btn-delete" data-del-preset="true" title="Xóa giao diện này">✕</button>
      </div>
    `;

    row.querySelector("[data-apply-preset]").addEventListener("click", () => {
      applySavedThemePreset(preset.id, false);
    });

    row.querySelector("[data-try-preset]").addEventListener("click", () => {
      const threshold = Number(preset.celebrateThreshold || 10);
      const demoColor = preset.situationColors?.celebrate || "gold";
      sendOverlayNotification({
        title: preset.name.toUpperCase(),
        name: "Hoàng Ngọc Minh Anh",
        delta: threshold,
        total: 50,
        reason: `Thử giao diện ${preset.name}`,
        type: "celebrate",
        color: demoColor,
        style: preset.style || DEFAULT_STYLE,
        scale: Number(preset.scale) || settings.scale
      });
    });

    row.querySelector("[data-del-preset]").addEventListener("click", () => {
      if (!confirm(`Xóa giao diện đã lưu "${preset.name}"?`)) return;
      settings.savedThemes = settings.savedThemes.filter(p => p.id !== preset.id);
      if (settings.activePresetId === preset.id) settings.activePresetId = "";
      saveSettings();
      saveWorkspace();
      renderStyleSelect();
      renderSavedThemesList();
      showWebToast(`Đã xóa "${preset.name}"`);
    });

    savedThemesList.appendChild(row);
  });
}

function getHexForColorValue(val) {
  if (typeof val === "string" && val.startsWith("#")) return val;
  const found = COLOR_PRESETS.find(p => p.key === val);
  return found ? found.hex : "#10b981";
}

function buildColorSelectOptions(currentVal, includeAuto = false) {
  const isCustomHex = typeof currentVal === "string" && currentVal.startsWith("#");
  let html = includeAuto
    ? `<option value="auto" ${!currentVal || currentVal === "auto" ? "selected" : ""}>✨ Theo tình huống</option>`
    : "";
  html += COLOR_PRESETS.map(
    p => `<option value="${p.key}" ${currentVal === p.key ? "selected" : ""}>${p.label}</option>`
  ).join("");
  if (isCustomHex) {
    html += `<option value="${currentVal}" selected>🎨 Tự chọn (${currentVal})</option>`;
  }
  return html;
}

function renderCustomizeModal() {
  renderStyleGallery();
  renderSavedThemesList();
  inpCelebrateThreshold.value = String(settings.celebrateThreshold ?? 10);

  // 1. Situation color rows
  const situations = [
    { key: "studentAdd", label: "👤 Cộng điểm Cá nhân (HS)", sample: { name: "Hoàng Ngọc Minh Anh", delta: 2, total: 12, type: "add", reason: "Phát biểu hay" } },
    { key: "groupAdd", label: "👥 Cộng điểm Nhóm", sample: { title: "CỘNG ĐIỂM NHÓM", name: "Nhóm 1", delta: 5, total: 25, type: "add", reason: "Hoạt động nhóm tốt" } },
    { key: "celebrate", label: "⭐ Điểm Xuất sắc (≥ mốc)", sample: { name: "Hoàng Ngọc Minh Anh", delta: Number(settings.celebrateThreshold || 10), total: 40, type: "celebrate", reason: "Xuất sắc!" } },
    { key: "subtract", label: "🔻 Trừ điểm (HS & Nhóm)", sample: { name: "Nhóm 2", delta: -1, total: 14, type: "subtract", reason: "Cần chú ý hơn" } },
    { key: "info", label: "📢 Thông báo tự do", sample: { title: "THÔNG BÁO", name: "Hết giờ thảo luận!", message: "Mời các nhóm trình bày", type: "info" } },
    { key: "randomPick", label: "🎲 Gọi ngẫu nhiên trả lời", sample: { title: "MỜI TRẢ LỜI", name: "Hoàng Ngọc Minh Anh", message: "Dãy 2 • Bàn 3 • Đang có 12 điểm", type: "pick", candidates: ["Nguyễn Văn An", "Trần Thị Bình", "Lê Minh Châu", "Hoàng Ngọc Minh Anh"], spinDuration: getRandomSpinDurationMs(), duration: getRandomSpinDurationMs() + 4000 } }
  ];

  situationColorList.innerHTML = "";
  situations.forEach(sit => {
    const curColor = settings.situationColors[sit.key] || DEFAULT_SITUATION_COLORS[sit.key];
    const row = document.createElement("div");
    row.className = "custom-row";
    row.innerHTML = `
      <span class="custom-row-label">${sit.label}</span>
      <div class="custom-row-controls">
        <select data-sit-select="${sit.key}">${buildColorSelectOptions(curColor, false)}</select>
        <input type="color" class="color-picker-mini" value="${getHexForColorValue(curColor)}" title="Chọn màu tự do" />
        <button type="button" class="btn btn-ghost btn-sm" title="Xem thử trên màn hình">Thử</button>
      </div>
    `;

    const sel = row.querySelector("select");
    const picker = row.querySelector('input[type="color"]');
    const btnTry = row.querySelector("button");

    sel.addEventListener("change", () => {
      settings.situationColors[sit.key] = sel.value;
      picker.value = getHexForColorValue(sel.value);
      saveSettings();
      saveWorkspace();
    });

    picker.addEventListener("input", () => {
      settings.situationColors[sit.key] = picker.value;
      let customOpt = sel.querySelector('option[data-custom-hex="true"]');
      if (!customOpt) {
        customOpt = document.createElement("option");
        customOpt.setAttribute("data-custom-hex", "true");
        sel.appendChild(customOpt);
      }
      customOpt.value = picker.value;
      customOpt.textContent = `🎨 Tự chọn (${picker.value})`;
      sel.value = picker.value;
      saveSettings();
    });

    picker.addEventListener("change", () => {
      saveWorkspace();
    });

    btnTry.addEventListener("click", () => {
      sendOverlayNotification({
        ...sit.sample,
        color: settings.situationColors[sit.key]
      });
    });

    situationColorList.appendChild(row);
  });

  // 2. Quick score buttons + per-score color rows
  scoreButtonConfigList.innerHTML = "";
  settings.quickScores.forEach(val => {
    const key = String(val);
    const curColor = settings.scoreColors[key] || "auto";
    const isPos = val > 0;
    const label = isPos ? `+${val}` : `${val}`;

    const row = document.createElement("div");
    row.className = "custom-row";
    row.innerHTML = `
      <span class="score-pill-preview ${isPos ? "pos" : "neg"}">${label}</span>
      <div class="custom-row-controls">
        <select>${buildColorSelectOptions(curColor, true)}</select>
        <input type="color" class="color-picker-mini" value="${getHexForColorValue(curColor === "auto" ? resolveNotificationColor(val, false) : curColor)}" title="Chọn màu tự do cho nút ${label}" />
        <button type="button" class="btn btn-ghost btn-sm" data-try="true" title="Thử nút ${label}">Thử</button>
        <button type="button" class="btn-delete" data-remove="true" title="Xóa nút ${label}">✕</button>
      </div>
    `;

    const sel = row.querySelector("select");
    const picker = row.querySelector('input[type="color"]');
    const btnTry = row.querySelector('[data-try="true"]');
    const btnRemove = row.querySelector('[data-remove="true"]');

    sel.addEventListener("change", () => {
      if (sel.value === "auto") delete settings.scoreColors[key];
      else settings.scoreColors[key] = sel.value;
      saveSettings();
      saveWorkspace();
      picker.value = getHexForColorValue(sel.value === "auto" ? resolveNotificationColor(val, false) : sel.value);
    });

    picker.addEventListener("input", () => {
      settings.scoreColors[key] = picker.value;
      let customOpt = sel.querySelector('option[data-custom-hex="true"]');
      if (!customOpt) {
        customOpt = document.createElement("option");
        customOpt.setAttribute("data-custom-hex", "true");
        sel.appendChild(customOpt);
      }
      customOpt.value = picker.value;
      customOpt.textContent = `🎨 Tự chọn (${picker.value})`;
      sel.value = picker.value;
      saveSettings();
    });

    picker.addEventListener("change", () => {
      saveWorkspace();
    });

    btnTry.addEventListener("click", () => {
      const tab = getActiveTab();
      const isGroupTab = tab.kind === "groups";
      const threshold = Number(settings.celebrateThreshold || 10);
      const type = val < 0 ? "subtract" : val >= threshold ? "celebrate" : "add";
      sendOverlayNotification({
        name: `Thử nút ${label} điểm`,
        delta: val,
        total: Math.max(0, 20 + val),
        reason: "Xem thử màu sắc & hiệu ứng",
        type,
        color: resolveNotificationColor(val, isGroupTab, false)
      });
    });

    btnRemove.addEventListener("click", () => {
      if (settings.quickScores.length <= 1) {
        showWebToast("Cần giữ lại ít nhất 1 nút điểm!");
        return;
      }
      settings.quickScores = settings.quickScores.filter(v => v !== val);
      delete settings.scoreColors[key];
      saveSettings();
      saveWorkspace();
      renderCustomizeModal();
      renderItems();
    });

    scoreButtonConfigList.appendChild(row);
  });
}

function openCustomizeModal() {
  renderCustomizeModal();
  customizeModal.classList.remove("hidden");
}

function closeCustomizeModal() {
  customizeModal.classList.add("hidden");
}

btnCustomizeModal.addEventListener("click", openCustomizeModal);
btnCloseCustomize.addEventListener("click", closeCustomizeModal);
btnDoneCustomize.addEventListener("click", closeCustomizeModal);
customizeModal.addEventListener("click", e => {
  if (e.target === customizeModal) closeCustomizeModal();
});

inpCelebrateThreshold.addEventListener("change", () => {
  const n = Number(inpCelebrateThreshold.value);
  if (Number.isFinite(n) && n > 0) {
    settings.celebrateThreshold = n;
    saveSettings();
    saveWorkspace();
  }
});

addScoreBtnForm.addEventListener("submit", e => {
  e.preventDefault();
  const val = Number(inpNewScoreVal.value.trim().replace(",", "."));
  if (!Number.isFinite(val) || val === 0) {
    showWebToast("Vui lòng nhập số khác 0 (VD: 1, 2, 5, -1, -2).");
    return;
  }
  if (settings.quickScores.includes(val)) {
    showWebToast(`Nút ${val > 0 ? "+" + val : val} đã có sẵn!`);
    return;
  }
  settings.quickScores.push(val);
  // Keep positive buttons sorted ascending first, then negative buttons descending (-1, -2, -5)
  settings.quickScores.sort((a, b) => {
    if (a > 0 && b > 0) return a - b;
    if (a < 0 && b < 0) return b - a;
    return a > 0 ? -1 : 1;
  });
  inpNewScoreVal.value = "";
  saveSettings();
  saveWorkspace();
  renderCustomizeModal();
  renderItems();
  showWebToast(`Đã thêm nút ${val > 0 ? "+" + val : val} điểm!`);
});

saveThemeForm.addEventListener("submit", e => {
  e.preventDefault();
  const name = inpThemePresetName.value.trim();
  if (!name) return;

  if (!Array.isArray(settings.savedThemes)) settings.savedThemes = [];
  const existing = settings.savedThemes.find(p => p.name.toLowerCase() === name.toLowerCase());
  const snapshot = {
    id: existing ? existing.id : makeId("thm"),
    name,
    style: settings.style || DEFAULT_STYLE,
    scale: Number(settings.scale) || 1.8,
    position: settings.position,
    duration: Number(settings.duration) || 3500,
    celebrateThreshold: Number(settings.celebrateThreshold) || 10,
    situationColors: { ...settings.situationColors },
    scoreColors: { ...settings.scoreColors },
    quickScores: [...settings.quickScores]
  };

  if (existing) {
    Object.assign(existing, snapshot);
  } else {
    settings.savedThemes.push(snapshot);
  }
  settings.activePresetId = snapshot.id;
  inpThemePresetName.value = "";
  saveSettings();
  saveWorkspace();
  renderStyleSelect();
  renderSavedThemesList();
  showWebToast(`Đã lưu giao diện "${name}"!`);
});

btnResetCustomize.addEventListener("click", () => {
  if (!confirm("Khôi phục kiểu bảng mặc định (Neon Glass), nút điểm và màu sắc về mặc định? (Các giao diện bạn đã lưu vẫn được giữ nguyên)")) return;
  settings.style = DEFAULT_STYLE;
  settings.activePresetId = "";
  settings.quickScores = [...DEFAULT_QUICK_SCORES];
  settings.celebrateThreshold = 10;
  settings.situationColors = { ...DEFAULT_SITUATION_COLORS };
  settings.scoreColors = {};
  saveSettings();
  saveWorkspace();
  renderStyleSelect();
  renderCustomizeModal();
  renderItems();
  showWebToast("Đã khôi phục giao diện & nút điểm mặc định.");
});

btnResetScores.addEventListener("click", () => {
  const tab = getActiveTab();
  if (!confirm(`Đặt lại điểm của tất cả mục trong tab "${tab.name}" về 0?`)) return;
  tab.items.forEach(x => (x.score = 0));
  saveWorkspace();
  renderAll();
  showWebToast(`Đã đặt lại điểm tab "${tab.name}" về 0.`);
});

btnClearHistory.addEventListener("click", () => {
  history = [];
  renderHistory();
});

btnTestNotify.addEventListener("click", () => {
  const threshold = Number(settings.celebrateThreshold || 10);
  const delta = threshold;
  sendOverlayNotification({
    name: "Nhóm 1 — Kiểm tra",
    delta,
    total: 50,
    reason: "Điều khiển từ xa mượt mà!",
    type: "celebrate",
    color: resolveNotificationColor(delta, true, false)
  });
});

// Connect modal
statusBadge.addEventListener("click", openConnectModal);
btnConnectModal.addEventListener("click", openConnectModal);
btnCloseConnect.addEventListener("click", closeConnectModal);
connectModal.addEventListener("click", e => {
  if (e.target === connectModal) closeConnectModal();
});

quickRoomForm.addEventListener("submit", e => {
  e.preventDefault();
  const code = inpQuickRoom.value.trim();
  if (!code) return;
  settings.roomCode = code;
  if (!isLocalConnected) settings.transportMode = "online";
  saveSettings();
  applySettingsToUI();
  updateStatusBadge();
  connectOnlineSyncStream(true);
  showWebToast(`Đã kết nối Mã phòng: ${code}`);
});

btnSaveRoom.addEventListener("click", () => {
  const code = inpRoomCode.value.trim();
  settings.roomCode = code;
  saveSettings();
  updateOnlineSharePreview();
  updateStatusBadge();
  connectOnlineSyncStream(true);
  showWebToast(code ? `Đã lưu Mã phòng: ${code}` : "Đã xóa Mã phòng");
});

btnCopyRoom.addEventListener("click", () => {
  const code = inpRoomCode.value.trim();
  if (code) window.copyText(code);
});

btnRegenRoom.addEventListener("click", async () => {
  if (!confirm("Đổi Mã phòng mới? Các điện thoại đang dùng mã cũ sẽ cần nhập lại mã mới.")) return;
  try {
    const res = await fetch(`${localApiBase}/api/room/regenerate`, { method: "POST" });
    const data = await res.json();
    if (data.ok && data.roomCode) {
      settings.roomCode = data.roomCode;
      saveSettings();
      inpRoomCode.value = data.roomCode;
      updateOnlineSharePreview();
      updateStatusBadge();
      showWebToast(`Đã tạo Mã phòng mới: ${data.roomCode}`);
    }
  } catch {
    showWebToast("Không thể đổi mã phòng (chỉ đổi được khi mở từ Laptop).");
  }
});

inpHostedUrl.addEventListener("input", () => {
  settings.hostedUrl = inpHostedUrl.value.trim();
  saveSettings();
  updateOnlineSharePreview();
});

btnCopyOnlineLink.addEventListener("click", () => {
  if (lnkOnlineShare.href && lnkOnlineShare.href !== "#") {
    window.copyText(lnkOnlineShare.href);
  }
});

selTransportMode.addEventListener("change", () => {
  settings.transportMode = selTransportMode.value;
  saveSettings();
  updateStatusBadge();
});

// Custom Announcement Modal
function closeModal() {
  customModal.classList.add("hidden");
}
btnCustomModal.addEventListener("click", () => {
  customModal.classList.remove("hidden");
  document.getElementById("inpCustomName").focus();
});
btnCloseModal.addEventListener("click", closeModal);
btnCancelModal.addEventListener("click", closeModal);
customModal.addEventListener("click", e => {
  if (e.target === customModal) closeModal();
});

customNotifyForm.addEventListener("submit", e => {
  e.preventDefault();
  const title = document.getElementById("inpCustomTitle").value.trim() || "THÔNG BÁO";
  const name = document.getElementById("inpCustomName").value.trim();
  const message = document.getElementById("inpCustomMessage").value.trim();
  if (!name) return;

  sendOverlayNotification({
    title,
    name,
    message,
    type: "info",
    color: resolveNotificationColor(0, false, true)
  });
  document.getElementById("inpCustomName").value = "";
  document.getElementById("inpCustomMessage").value = "";
  closeModal();
});

// ---------- Voice & Smart Vietnamese Search ----------

function normalizeVi(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function scoreVietnameseMatch(itemName, rawQuery) {
  const normName = normalizeVi(itemName);
  const normQuery = normalizeVi(rawQuery);
  if (!normQuery) return 1;

  // Exact full match
  if (normName === normQuery) return 1200;

  // Ends with query (e.g., "Hoàng Ngọc Minh Anh" ends with "Minh Anh")
  if (normName.endsWith(" " + normQuery)) return 1050;

  // Exact substring match (with accents bonus)
  if (itemName.toLowerCase().includes(rawQuery.trim().toLowerCase())) return 950;
  if (normName.includes(normQuery)) return 880;

  // Token matching (supports "Hoàng Anh" matching "Hoàng Ngọc Minh Anh" & minor voice typos)
  const nameTokens = normName.split(" ");
  const queryTokens = normQuery.split(" ").filter(Boolean);
  if (queryTokens.length === 0) return 0;

  let matchedCount = 0;
  let score = 0;

  for (const qt of queryTokens) {
    let bestTokenScore = 0;
    for (let i = 0; i < nameTokens.length; i++) {
      const nt = nameTokens[i];
      const isLastWord = i === nameTokens.length - 1;
      if (nt === qt) {
        bestTokenScore = Math.max(bestTokenScore, isLastWord ? 220 : 180);
      } else if (nt.startsWith(qt) && qt.length >= 2) {
        bestTokenScore = Math.max(bestTokenScore, 140);
      } else if (qt.length >= 3 && Math.abs(nt.length - qt.length) <= 1 && levenshtein(nt, qt) <= 1) {
        bestTokenScore = Math.max(bestTokenScore, 110);
      }
    }
    if (bestTokenScore > 0) {
      matchedCount++;
      score += bestTokenScore;
    }
  }

  // Require all query words to match when 1-2 words, or at least >= 65% for longer phrases
  const required = queryTokens.length <= 2 ? queryTokens.length : Math.ceil(queryTokens.length * 0.65);
  return matchedCount >= required ? score : 0;
}

function highlightVietnameseMatch(originalName, rawQuery) {
  const queryTokens = normalizeVi(rawQuery).split(" ").filter(Boolean);
  if (queryTokens.length === 0) return escapeHtml(originalName);

  const words = originalName.split(/(\s+)/);
  return words
    .map(part => {
      if (/^\s+$/.test(part)) return part;
      const normWord = normalizeVi(part);
      const isHit = queryTokens.some(
        qt =>
          normWord === qt ||
          (qt.length >= 2 && normWord.startsWith(qt)) ||
          (qt.length >= 3 && Math.abs(normWord.length - qt.length) <= 1 && levenshtein(normWord, qt) <= 1)
      );
      return isHit ? `<mark class="match-hl">${escapeHtml(part)}</mark>` : escapeHtml(part);
    })
    .join("");
}

function parseVoiceTranscript(rawText, isGroupTab) {
  let cleaned = String(rawText || "").trim();
  let suggestedDelta = null;

  // Detect optional score command like "Minh Anh cộng 5" or "Minh Anh trừ 2 điểm"
  const cmdMatch = cleaned.match(/\b(cộng|cong|thêm|them|\+|trừ|tru|-)\s*(\d+(?:[.,]\d+)?)\s*(điểm|diem)?\s*$/i);
  if (cmdMatch) {
    const verb = cmdMatch[1].toLowerCase();
    const num = Number(cmdMatch[2].replace(",", "."));
    if (Number.isFinite(num) && num > 0) {
      const isSub = verb === "trừ" || verb === "tru" || verb === "-";
      suggestedDelta = isSub ? -num : num;
      cleaned = cleaned.slice(0, cmdMatch.index).trim();
    }
  }

  // Strip common Vietnamese filler prefixes
  const fillerPrefix = isGroupTab
    ? /^(tìm|kiếm|cộng điểm|trừ điểm|cho)\s+/i
    : /^(tìm|kiếm|cộng điểm|trừ điểm|học sinh|bạn|em|cho)\s+/i;

  for (let i = 0; i < 3; i++) {
    const next = cleaned.replace(fillerPrefix, "").trim();
    if (!next || next === cleaned) break;
    cleaned = next;
  }

  return { nameQuery: cleaned, suggestedDelta };
}

function updateVoiceQuickActionBanner(displayItems) {
  if (isListening) return;

  if (voiceSuggestedDelta !== null && displayItems.length > 0) {
    const top = displayItems[0];
    const sign = voiceSuggestedDelta > 0 ? "+" : "";
    const cls = voiceSuggestedDelta > 0 ? "btn-primary" : "btn-secondary";
    voiceStatusBar.className = "voice-status-bar";
    voiceStatusBar.innerHTML = `
      <span>🎙️ Gợi ý nhanh: <strong>${escapeHtml(top.name)}</strong> (${sign}${voiceSuggestedDelta} điểm)</span>
      <div class="inline-row">
        <button id="btnConfirmVoiceScore" class="btn ${cls} btn-sm" type="button">⚡ Xác nhận ${sign}${voiceSuggestedDelta}</button>
        <button id="btnDismissVoiceBar" class="btn btn-ghost btn-sm" type="button">Đóng</button>
      </div>
    `;
    voiceStatusBar.querySelector("#btnConfirmVoiceScore").addEventListener("click", () => {
      const delta = voiceSuggestedDelta;
      voiceSuggestedDelta = null;
      voiceStatusBar.classList.add("hidden");
      changeScore(top.id, delta);
    });
    voiceStatusBar.querySelector("#btnDismissVoiceBar").addEventListener("click", () => {
      voiceSuggestedDelta = null;
      voiceStatusBar.classList.add("hidden");
    });
    return;
  }

  voiceStatusBar.classList.add("hidden");
}

function clearSearch(rerender = true) {
  searchQuery = "";
  voiceSuggestedDelta = null;
  inpSearch.value = "";
  btnClearSearch.classList.add("hidden");
  if (!isListening) voiceStatusBar.classList.add("hidden");
  if (rerender) renderItems();
}

function setListeningUI(active, message = "") {
  isListening = active;
  btnVoiceSearch.classList.toggle("listening", active);
  voiceBtnLabel.textContent = active ? "Đang nghe..." : "Nói tên";

  if (active) {
    voiceStatusBar.className = "voice-status-bar listening";
    voiceStatusBar.innerHTML = `
      <span>🎙️ ${escapeHtml(message || "Đang nghe... Hãy nói tên học sinh (VD: Minh Anh, hoặc Minh Anh cộng 5)")}</span>
      <button id="btnStopVoiceNow" class="btn btn-ghost btn-sm" type="button">Dừng</button>
    `;
    voiceStatusBar.querySelector("#btnStopVoiceNow").addEventListener("click", stopVoiceSearch);
  }
}

function stopVoiceSearch() {
  if (speechRecognition) {
    try { speechRecognition.stop(); } catch {}
  }
  setListeningUI(false);
  updateVoiceQuickActionBanner([]);
}

function startVoiceSearch() {
  if (isListening) {
    stopVoiceSearch();
    return;
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    showWebToast("Trình duyệt chưa hỗ trợ Micro trực tiếp — Hãy bấm nút Micro trên bàn phím điện thoại vào ô tìm kiếm!");
    inpSearch.focus();
    return;
  }

  const tab = getActiveTab();
  const isGroupTab = tab.kind === "groups";

  const rec = new SpeechRec();
  speechRecognition = rec;
  rec.lang = "vi-VN";
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 3;

  setListeningUI(true);

  rec.onresult = event => {
    const result = event.results[event.results.length - 1];
    const primaryTranscript = result[0]?.transcript || "";
    const parsed = parseVoiceTranscript(primaryTranscript, isGroupTab);

    // If final result, also test alternatives in case alternative #2/#3 matches a student better
    let bestQuery = parsed.nameQuery;
    let bestDelta = parsed.suggestedDelta;

    if (result.isFinal && result.length > 1) {
      let bestHitScore = tab.items.reduce((max, it) => Math.max(max, scoreVietnameseMatch(it.name, bestQuery)), 0);
      for (let i = 1; i < result.length; i++) {
        const altParsed = parseVoiceTranscript(result[i].transcript || "", isGroupTab);
        const altScore = tab.items.reduce((max, it) => Math.max(max, scoreVietnameseMatch(it.name, altParsed.nameQuery)), 0);
        if (altScore > bestHitScore) {
          bestHitScore = altScore;
          bestQuery = altParsed.nameQuery;
          bestDelta = altParsed.suggestedDelta;
        }
      }
    }

    searchQuery = bestQuery;
    inpSearch.value = bestQuery;
    voiceSuggestedDelta = result.isFinal ? bestDelta : null;

    if (!result.isFinal) {
      setListeningUI(true, `Đang nghe: "${primaryTranscript}"...`);
    }
    renderItems();
  };

  rec.onerror = event => {
    setListeningUI(false);
    voiceStatusBar.classList.add("hidden");
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      if (window.location.protocol === "http:" && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
        showWebToast("Điện thoại cần mở qua link HTTPS trực tuyến (Netlify/GitHub Pages) để dùng Micro!");
      } else {
        showWebToast("Vui lòng cho phép quyền Micro trong trình duyệt để tìm bằng giọng nói.");
      }
    } else if (event.error === "no-speech") {
      showWebToast("Chưa nghe thấy giọng nói, hãy bấm lại và nói rõ tên học sinh.");
    } else if (event.error !== "aborted") {
      showWebToast("Không thể nhận diện giọng nói (" + event.error + ").");
    }
  };

  rec.onend = () => {
    setListeningUI(false);
    renderItems();
  };

  try {
    rec.start();
  } catch {
    setListeningUI(false);
  }
}

inpSearch.addEventListener("input", () => {
  searchQuery = inpSearch.value;
  voiceSuggestedDelta = null;
  renderItems();
});

btnClearSearch.addEventListener("click", () => {
  clearSearch(true);
  inpSearch.focus();
});

btnVoiceSearch.addEventListener("click", startVoiceSearch);

// ---------- Real-Time Workspace Sync & MQTT WebSocket Relay ----------

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder();

function mqttTopicNotify(room) {
  return `scoreoverlay/v2/${room}/notify`;
}
function mqttTopicSync(room) {
  return `scoreoverlay/v2/${room}/sync`;
}
function mqttTopicSyncReq(room) {
  return `scoreoverlay/v2/${room}/syncreq`;
}

function mqttEncodeString(str) {
  const b = utf8Enc.encode(str);
  const out = new Uint8Array(2 + b.length);
  out[0] = (b.length >> 8) & 0xff;
  out[1] = b.length & 0xff;
  out.set(b, 2);
  return out;
}

function mqttWrapFixedHeader(headerByte, bodyBytes) {
  const lenBytes = [];
  let x = bodyBytes.length;
  do {
    let enc = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) enc |= 128;
    lenBytes.push(enc);
  } while (x > 0);

  const out = new Uint8Array(1 + lenBytes.length + bodyBytes.length);
  out[0] = headerByte;
  out.set(lenBytes, 1);
  out.set(bodyBytes, 1 + lenBytes.length);
  return out;
}

function mqttConcat(...arrays) {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function mqttBuildConnect(clientId) {
  const proto = mqttEncodeString("MQTT");
  const flags = new Uint8Array([0x04, 0x02, 0x00, 0x3c]); // MQTT 3.1.1, CleanSession, KeepAlive 60s
  const cid = mqttEncodeString(clientId);
  return mqttWrapFixedHeader(0x10, mqttConcat(proto, flags, cid));
}

function mqttBuildSubscribe(packetId, topic) {
  const pid = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const t = mqttEncodeString(topic);
  const qos = new Uint8Array([0x00]);
  return mqttWrapFixedHeader(0x82, mqttConcat(pid, t, qos));
}

function mqttBuildPublish(topic, payloadStr, retain = false) {
  const t = mqttEncodeString(topic);
  const p = utf8Enc.encode(payloadStr);
  return mqttWrapFixedHeader(retain ? 0x31 : 0x30, mqttConcat(t, p));
}

function closeMqttConnection() {
  clearInterval(mqttPingTimer);
  clearTimeout(mqttReconnectTimer);
  mqttPingTimer = null;
  mqttReconnectTimer = null;
  mqttConnected = false;
  mqttRoom = "";
  mqttRxBuffer = new Uint8Array(0);
  if (mqttWs) {
    try {
      mqttWs.onclose = null;
      mqttWs.onerror = null;
      mqttWs.onmessage = null;
      mqttWs.close();
    } catch {}
    mqttWs = null;
  }
}

function sendOrQueueMqttPacket(room, packet) {
  if (!mqttWs || mqttRoom !== room) {
    connectOnlineSyncStream(false);
  }
  if (mqttWs && mqttConnected && mqttWs.readyState === WebSocket.OPEN) {
    try {
      mqttWs.send(packet);
      return true;
    } catch {}
  }
  if (mqttPendingQueue.length < 30) {
    mqttPendingQueue.push(packet);
  }
  return true;
}

function sendMqttNotification(room, payloadObj) {
  const pkt = mqttBuildPublish(mqttTopicNotify(room), JSON.stringify(payloadObj), false);
  return sendOrQueueMqttPacket(room, pkt);
}

function scheduleWorkspaceSync() {
  clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    if (isLocalConnected && settings.transportMode !== "online") {
      // Laptop server saves to disk AND publishes retained MQTT sync packet
      pushWorkspaceToLocalServer();
    } else if (settings.roomCode) {
      publishWorkspaceOnline(JSON.stringify(workspace));
    }
  }, 250);
}

async function pushWorkspaceToLocalServer(force = false) {
  if (!isLocalConnected) return null;
  try {
    const res = await fetch(`${localApiBase}/api/workspace${force ? "?force=1" : ""}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(workspace)
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function pullWorkspaceFromLocalServer() {
  if (!isLocalConnected) return false;
  try {
    const res = await fetch(`${localApiBase}/api/workspace`, { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json();
    if (data && Array.isArray(data.tabs)) {
      return applyIncomingWorkspace(data, false);
    }
  } catch {}
  return false;
}

function publishWorkspaceOnline(workspaceJson) {
  const room = (settings.roomCode || "").trim();
  if (!room) return;
  const envelope = JSON.stringify({
    sender: CLIENT_ID,
    workspace: workspaceJson
  });
  const pkt = mqttBuildPublish(mqttTopicSync(room), envelope, true);
  sendOrQueueMqttPacket(room, pkt);
}

function requestOnlineSync() {
  const room = (settings.roomCode || "").trim();
  if (!room) return;
  const pkt = mqttBuildPublish(mqttTopicSyncReq(room), JSON.stringify({ sender: CLIENT_ID }), false);
  sendOrQueueMqttPacket(room, pkt);
}

function applyIncomingWorkspace(incoming, notifyUser = false, force = false) {
  if (!incoming || !Array.isArray(incoming.tabs) || incoming.tabs.length === 0) return false;
  const incomingTs = Number(incoming.updatedAt || 0);
  const currentTs = Number(workspace.updatedAt || 0);
  if (!force && currentTs > 0 && incomingTs > 0 && incomingTs <= currentTs) return false;

  const prevActiveId = workspace.activeTabId;
  const prevCallId = workspace.activeCall?.id || "";
  workspace = incoming;
  if (!workspace.tabs.some(t => t.id === workspace.activeTabId)) {
    workspace.activeTabId = workspace.tabs.some(t => t.id === prevActiveId) ? prevActiveId : workspace.tabs[0].id;
  }

  pendingForcePullFromPc = false;

  // Apply synced score buttons & situation colors if included
  if (incoming.customConfig && typeof incoming.customConfig === "object") {
    const cfg = incoming.customConfig;
    if (Array.isArray(cfg.quickScores) && cfg.quickScores.length > 0) {
      settings.quickScores = cfg.quickScores;
    }
    if (Number.isFinite(Number(cfg.celebrateThreshold)) && Number(cfg.celebrateThreshold) > 0) {
      settings.celebrateThreshold = Number(cfg.celebrateThreshold);
    }
    if (cfg.situationColors && typeof cfg.situationColors === "object") {
      settings.situationColors = { ...DEFAULT_SITUATION_COLORS, ...cfg.situationColors };
    }
    if (cfg.scoreColors && typeof cfg.scoreColors === "object") {
      settings.scoreColors = cfg.scoreColors;
    }
    if (Number.isFinite(Number(cfg.scale)) && Number(cfg.scale) >= 0.6) {
      settings.scale = Number(cfg.scale);
    }
    if (typeof cfg.style === "string" && cfg.style) {
      settings.style = cfg.style;
    }
    if (typeof cfg.activePresetId === "string") {
      settings.activePresetId = cfg.activePresetId;
    }
    if (Array.isArray(cfg.savedThemes)) {
      settings.savedThemes = cfg.savedThemes;
    }
    saveSettings();
    applySettingsToUI();
  }

  localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
  renderAll();
  if (notifyUser) {
    showWebToast("Đã đồng bộ danh sách mới nhất!");
  } else if (
    incoming.activeCall &&
    incoming.activeCall.id &&
    incoming.activeCall.id !== prevCallId &&
    incoming.activeCall.status === "waiting"
  ) {
    showWebToast(`🎲 Đang gọi: ${incoming.activeCall.itemName}`);
  }
  return true;
}

function handleMqttIncomingBytes(chunk) {
  mqttRxBuffer = mqttConcat(mqttRxBuffer, chunk);

  while (mqttRxBuffer.length >= 2) {
    const header = mqttRxBuffer[0];
    let multiplier = 1;
    let remainingLength = 0;
    let pos = 1;
    let encodedByte = 0;

    do {
      if (pos >= mqttRxBuffer.length) return; // wait for more bytes
      encodedByte = mqttRxBuffer[pos++];
      remainingLength += (encodedByte & 127) * multiplier;
      multiplier *= 128;
      if (multiplier > 128 * 128 * 128) {
        mqttRxBuffer = new Uint8Array(0);
        return;
      }
    } while ((encodedByte & 128) !== 0);

    const totalLen = pos + remainingLength;
    if (mqttRxBuffer.length < totalLen) return; // wait for full packet

    const body = mqttRxBuffer.slice(pos, totalLen);
    mqttRxBuffer = mqttRxBuffer.slice(totalLen);

    const pktType = (header >> 4) & 0x0f;
    if (pktType === 2) {
      // CONNACK
      mqttConnected = true;
      updateStatusBadge();
      if (mqttWs && mqttWs.readyState === WebSocket.OPEN && mqttRoom) {
        mqttWs.send(mqttBuildSubscribe(1, mqttTopicSync(mqttRoom)));
        while (mqttPendingQueue.length > 0) {
          mqttWs.send(mqttPendingQueue.shift());
        }
      }
    } else if (pktType === 9) {
      // SUBACK — now safe to request latest workspace from PC
      if (mqttNeedSyncReqAfterSub) {
        mqttNeedSyncReqAfterSub = false;
        requestOnlineSync();
      }
    } else if (pktType === 3) {
      // PUBLISH
      if (body.length < 2) continue;
      const topicLen = (body[0] << 8) | body[1];
      let offset = 2 + topicLen;
      if (body.length < offset) continue;
      const topic = utf8Dec.decode(body.slice(2, 2 + topicLen));
      const qos = (header >> 1) & 0x03;
      if (qos > 0) offset += 2;
      if (body.length < offset) continue;

      const payloadStr = utf8Dec.decode(body.slice(offset));
      if (mqttRoom && topic === mqttTopicSync(mqttRoom)) {
        try {
          const env = JSON.parse(payloadStr);
          if (env && env.sender !== CLIENT_ID && env.workspace) {
            const wsObj = typeof env.workspace === "string" ? JSON.parse(env.workspace) : env.workspace;
            const forceApply = Boolean(env.reply || pendingForcePullFromPc);
            const shouldNotify = Boolean(pendingForcePullFromPc);
            applyIncomingWorkspace(wsObj, shouldNotify, forceApply);
          }
        } catch {}
      }
    }
  }
}

function connectOnlineSyncStream(alsoRequestSync = false) {
  const room = (settings.roomCode || "").trim();
  if (!room) {
    closeMqttConnection();
    return;
  }

  // On Laptop directly connected to ScoreOverlay.exe, let ScoreOverlay.exe handle MQTT
  if (isLocalConnected && settings.transportMode !== "online") {
    closeMqttConnection();
    return;
  }

  if (mqttWs && mqttRoom === room && (mqttWs.readyState === WebSocket.OPEN || mqttWs.readyState === WebSocket.CONNECTING)) {
    if (alsoRequestSync) {
      if (mqttConnected) requestOnlineSync();
      else mqttNeedSyncReqAfterSub = true;
    }
    return;
  }

  closeMqttConnection();
  mqttRoom = room;
  if (alsoRequestSync) {
    mqttNeedSyncReqAfterSub = true;
  }

  const brokerUrl = MQTT_BROKERS[mqttBrokerIdx % MQTT_BROKERS.length];
  let ws;
  try {
    ws = new WebSocket(brokerUrl, "mqtt");
  } catch {
    return;
  }

  ws.binaryType = "arraybuffer";
  mqttWs = ws;

  ws.onopen = () => {
    if (mqttWs !== ws) return;
    mqttRxBuffer = new Uint8Array(0);
    ws.send(mqttBuildConnect(CLIENT_ID));
    clearInterval(mqttPingTimer);
    mqttPingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN && mqttConnected) {
        try {
          ws.send(new Uint8Array([0xc0, 0x00]));
        } catch {}
      }
    }, 25000);
  };

  ws.onmessage = ev => {
    if (mqttWs !== ws) return;
    if (ev.data instanceof ArrayBuffer) {
      handleMqttIncomingBytes(new Uint8Array(ev.data));
    }
  };

  const scheduleReconnect = () => {
    if (mqttWs !== ws) return;
    clearInterval(mqttPingTimer);
    mqttConnected = false;
    mqttWs = null;
    updateStatusBadge();
    if (settings.roomCode && (!isLocalConnected || settings.transportMode === "online")) {
      mqttBrokerIdx++;
      clearTimeout(mqttReconnectTimer);
      mqttReconnectTimer = setTimeout(() => connectOnlineSyncStream(false), 3000);
    }
  };

  ws.onerror = scheduleReconnect;
  ws.onclose = scheduleReconnect;
}

// Sync across multiple browser tabs on the same device
window.addEventListener("storage", event => {
  if (event.key === WORKSPACE_KEY && event.newValue) {
    try {
      const parsed = JSON.parse(event.newValue);
      applyIncomingWorkspace(parsed, false);
    } catch {}
  }
});

// Manual sync button
btnSyncNow.addEventListener("click", async () => {
  if (isLocalConnected) {
    const res = await pushWorkspaceToLocalServer(true);
    if (res && res.mqttConnected) {
      showWebToast("✅ Đã lưu & đẩy danh sách chuẩn từ PC lên phòng trực tuyến!");
    } else {
      showWebToast("Đã lưu vào PC (đang chờ kết nối mạng trực tuyến)...");
    }
  } else if (settings.roomCode) {
    pendingForcePullFromPc = true;
    if (mqttWs && mqttConnected && mqttWs.readyState === WebSocket.OPEN) {
      requestOnlineSync();
    } else {
      connectOnlineSyncStream(true);
    }
    showWebToast("🔄 Đang tải danh sách chuẩn từ PC...");
  } else {
    showWebToast("Hãy bật ScoreOverlay trên Laptop hoặc nhập Mã phòng để đồng bộ!");
    openConnectModal();
  }
});

// Export / Import JSON backup
btnExportJson.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `ScoreOverlay-DanhSach-${date}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showWebToast("Đã tải xuống file sao lưu danh sách!");
});

btnImportJson.addEventListener("click", () => {
  inpImportFile.value = "";
  inpImportFile.click();
});

inpImportFile.addEventListener("change", () => {
  const file = inpImportFile.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ""));
      if (!parsed || !Array.isArray(parsed.tabs) || parsed.tabs.length === 0) {
        showWebToast("File không hợp lệ!");
        return;
      }
      workspace = parsed;
      workspace.updatedAt = Date.now();
      if (!workspace.tabs.some(t => t.id === workspace.activeTabId)) {
        workspace.activeTabId = workspace.tabs[0].id;
      }
      saveWorkspace({ broadcast: true });
      renderAll();
      showWebToast(`Đã nhập ${workspace.tabs.length} tab danh sách & tự động đồng bộ!`);
    } catch {
      showWebToast("Không đọc được file JSON!");
    }
  };
  reader.readAsText(file);
});

// ---------- Classroom Seating Map (4 Columns 2+2 with Center Aisle) ----------

function makeSeatKey(col, row, slot) {
  return `c${col}_r${row}_s${slot}`;
}

function parseSeatKey(key) {
  const m = /^c(\d+)_r(\d+)_s(\d+)$/.exec(key || "");
  if (!m) return null;
  return { col: Number(m[1]), row: Number(m[2]), slot: Number(m[3]) };
}

function formatSeatLocation(key) {
  const info = parseSeatKey(key);
  if (!info) return "Chỗ ngồi";
  return `Dãy ${info.col + 1} • Bàn ${info.row + 1} • Vị trí ${info.slot + 1}`;
}

function cleanStaleSeats(tab) {
  const map = ensureSeatMap(tab);
  const validIds = new Set(tab.items.map(s => s.id));
  let changed = false;
  for (const [k, sid] of Object.entries(map.seats)) {
    if (!validIds.has(sid)) {
      delete map.seats[k];
      changed = true;
    }
  }
  return changed;
}

function assignStudentToSeat(tab, seatKey, studentId) {
  const map = ensureSeatMap(tab);
  // Find if this student already sits somewhere else
  let oldKey = null;
  for (const [k, sid] of Object.entries(map.seats)) {
    if (sid === studentId) {
      oldKey = k;
      break;
    }
  }

  const occupantAtTarget = map.seats[seatKey] || null;
  if (oldKey === seatKey) return;

  if (oldKey) {
    if (occupantAtTarget) {
      // Swap seats smoothly
      map.seats[oldKey] = occupantAtTarget;
    } else {
      delete map.seats[oldKey];
    }
  }

  map.seats[seatKey] = studentId;
  saveWorkspace();
  renderAll();
}

function renderSeatMap(tab, matchedIdSet = null) {
  const map = ensureSeatMap(tab);
  if (cleanStaleSeats(tab)) {
    saveWorkspace({ broadcast: false });
  }

  selDesksPerCol.value = String(map.desksPerCol);
  selSeatsPerDesk.value = String(map.seatsPerDesk);

  const studentById = new Map(tab.items.map(s => [s.id, s]));
  const seatedIds = new Set();

  seatMapBoard.innerHTML = "";

  const podium = document.createElement("div");
  podium.className = "teacher-podium";
  podium.textContent = map.teacherAtBottom
    ? "🧑‍🏫 BẢNG / BÀN GIÁO VIÊN (Góc nhìn từ bục giảng)"
    : "🧑‍🏫 BẢNG / BÀN GIÁO VIÊN";

  const gridWrap = document.createElement("div");
  gridWrap.className = "seat-grid-wrapper";

  // Column headers: Dãy 1, Dãy 2 | (aisle) | Dãy 3, Dãy 4
  const colOrder = map.teacherAtBottom ? [3, 2, 1, 0] : [0, 1, 2, 3];
  const gridCols = [1, 2, 4, 5];

  colOrder.forEach((colIdx, visualPos) => {
    const hdr = document.createElement("div");
    hdr.className = "seat-col-header";
    hdr.style.gridColumn = String(gridCols[visualPos]);
    hdr.style.gridRow = "1";
    hdr.textContent = `Dãy ${colIdx + 1}`;
    gridWrap.appendChild(hdr);
  });

  // Center aisle spanning all desk rows
  const aisle = document.createElement("div");
  aisle.className = "seat-aisle-col";
  aisle.style.gridColumn = "3";
  aisle.style.gridRow = `1 / span ${map.desksPerCol + 1}`;
  aisle.innerHTML = `<span class="seat-aisle-label">LỐI ĐI GIỮA</span>`;
  gridWrap.appendChild(aisle);

  // Desk rows (4 desks per column by default)
  const rowOrder = [];
  for (let r = 0; r < map.desksPerCol; r++) rowOrder.push(r);
  if (map.teacherAtBottom) rowOrder.reverse();

  rowOrder.forEach((rowIdx, visualRowPos) => {
    colOrder.forEach((colIdx, visualColPos) => {
      const desk = document.createElement("div");
      desk.className = "desk-box";
      desk.style.gridColumn = String(gridCols[visualColPos]);
      desk.style.gridRow = String(visualRowPos + 2);

      const deskHeader = document.createElement("div");
      deskHeader.className = "desk-box-header";
      deskHeader.innerHTML = `<span>Bàn ${rowIdx + 1}</span><span>D${colIdx + 1}</span>`;
      desk.appendChild(deskHeader);

      const seatsGrid = document.createElement("div");
      seatsGrid.className = `desk-seats seats-${map.seatsPerDesk}`;

      for (let slot = 0; slot < map.seatsPerDesk; slot++) {
        const key = makeSeatKey(colIdx, rowIdx, slot);
        const sid = map.seats[key];
        const student = sid ? studentById.get(sid) : null;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.seatKey = key;

        if (student) {
          seatedIds.add(student.id);
          btn.className = "seat-slot occupied";
          btn.draggable = true;
          btn.title = `${student.name} (${student.score} điểm) — Bấm để cộng điểm hoặc kéo để đổi chỗ`;

          if (matchedIdSet) {
            if (matchedIdSet.has(student.id)) btn.classList.add("seat-match");
            else btn.classList.add("seat-dim");
          }

          if (
            workspace.activeCall &&
            workspace.activeCall.status === "waiting" &&
            workspace.activeCall.tabId === tab.id &&
            workspace.activeCall.itemId === student.id
          ) {
            btn.classList.add("seat-called");
          }

          btn.innerHTML = `
            <span class="seat-name">${escapeHtml(student.name)}</span>
            <span class="seat-score-pill">${student.score} đ</span>
          `;

          btn.addEventListener("dragstart", e => {
            draggingStudentId = student.id;
            draggingFromSeatKey = key;
            e.dataTransfer?.setData("text/plain", student.id);
          });
        } else {
          btn.className = "seat-slot empty";
          if (matchedIdSet) btn.classList.add("seat-dim");
          btn.title = `Trống (${formatSeatLocation(key)}) — Bấm để xếp học sinh vào chỗ này`;
          btn.textContent = "+";
        }

        // Drag & drop target on every seat slot
        btn.addEventListener("dragover", e => {
          e.preventDefault();
          btn.classList.add("drag-over");
        });
        btn.addEventListener("dragleave", () => {
          btn.classList.remove("drag-over");
        });
        btn.addEventListener("drop", e => {
          e.preventDefault();
          btn.classList.remove("drag-over");
          const sidDropped = draggingStudentId || e.dataTransfer?.getData("text/plain");
          draggingStudentId = null;
          draggingFromSeatKey = null;
          if (sidDropped && studentById.has(sidDropped)) {
            assignStudentToSeat(tab, key, sidDropped);
          }
        });

        btn.addEventListener("click", () => openSeatActionModal(key));
        seatsGrid.appendChild(btn);
      }

      desk.appendChild(seatsGrid);
      gridWrap.appendChild(desk);
    });
  });

  if (map.teacherAtBottom) {
    seatMapBoard.appendChild(gridWrap);
    seatMapBoard.appendChild(podium);
  } else {
    seatMapBoard.appendChild(podium);
    seatMapBoard.appendChild(gridWrap);
  }

  // Render unassigned students tray below map
  const unassigned = tab.items.filter(s => !seatedIds.has(s.id));
  if (unassigned.length > 0) {
    unassignedTray.classList.remove("hidden");
    unassignedCountLabel.textContent = `Học sinh chưa xếp chỗ (${unassigned.length}):`;
    unassignedChips.innerHTML = "";
    unassigned.forEach(s => {
      const chip = document.createElement("span");
      chip.className = "unassigned-chip";
      chip.draggable = true;
      chip.textContent = `${s.name} (${s.score} đ)`;
      chip.title = "Kéo thả vào bàn trống trên sơ đồ, hoặc bấm vào ô trống để chọn";
      chip.addEventListener("dragstart", e => {
        draggingStudentId = s.id;
        draggingFromSeatKey = null;
        e.dataTransfer?.setData("text/plain", s.id);
      });
      unassignedChips.appendChild(chip);
    });
  } else {
    unassignedTray.classList.add("hidden");
  }
}

function openSeatActionModal(seatKey, forceAssignMode = false) {
  const tab = getActiveTab();
  if (tab.kind !== "students") return;
  const map = ensureSeatMap(tab);
  activeSeatKey = seatKey;

  const sid = map.seats[seatKey];
  const student = sid ? tab.items.find(s => s.id === sid) : null;

  seatModalSubtitle.textContent = formatSeatLocation(seatKey);

  if (student && !forceAssignMode) {
    seatModalTitle.textContent = "Cộng điểm nhanh";
    seatAssignBody.classList.add("hidden");
    seatOccupiedBody.classList.remove("hidden");

    seatStudentScore.textContent = String(student.score);
    seatStudentName.textContent = student.name;

    seatQuickScoreBtns.innerHTML = "";
    settings.quickScores.forEach(val => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `btn-score ${val > 0 ? "add" : "sub"}`;
      btn.textContent = val > 0 ? `+${val}` : `${val}`;
      btn.addEventListener("click", () => {
        changeScore(student.id, val);
        const updated = tab.items.find(s => s.id === student.id);
        if (updated) seatStudentScore.textContent = String(updated.score);
      });
      seatQuickScoreBtns.appendChild(btn);
    });

    const customBtn = document.createElement("button");
    customBtn.type = "button";
    customBtn.className = "btn-score custom";
    customBtn.textContent = "±";
    customBtn.title = "Nhập số điểm tùy chỉnh";
    customBtn.addEventListener("click", () => {
      const input = prompt(`Nhập số điểm cộng/trừ cho "${student.name}" (VD: 2, 15, hoặc -5):`, "2");
      if (input === null) return;
      const val = Number(input.trim().replace(",", "."));
      if (!Number.isFinite(val) || val === 0) {
        showWebToast("Vui lòng nhập một số khác 0.");
        return;
      }
      changeScore(student.id, val);
      const updated = tab.items.find(s => s.id === student.id);
      if (updated) seatStudentScore.textContent = String(updated.score);
    });
    seatQuickScoreBtns.appendChild(customBtn);
  } else {
    seatModalTitle.textContent = "Xếp học sinh vào chỗ ngồi";
    seatOccupiedBody.classList.add("hidden");
    seatAssignBody.classList.remove("hidden");
    inpSeatAssignSearch.value = "";
    inpSeatNewStudent.value = "";
    renderSeatAssignList();
    setTimeout(() => inpSeatAssignSearch.focus(), 50);
  }

  seatActionModal.classList.remove("hidden");
}

function renderSeatAssignList() {
  const tab = getActiveTab();
  const map = ensureSeatMap(tab);
  const query = normalizeVi(inpSeatAssignSearch.value);

  const seatOfStudent = new Map();
  for (const [k, sid] of Object.entries(map.seats)) {
    seatOfStudent.set(sid, k);
  }

  // Sort unassigned students first, then seated students
  const list = tab.items
    .filter(s => !query || scoreVietnameseMatch(s.name, inpSeatAssignSearch.value) > 0)
    .sort((a, b) => {
      const aSeated = seatOfStudent.has(a.id) ? 1 : 0;
      const bSeated = seatOfStudent.has(b.id) ? 1 : 0;
      return aSeated - bSeated;
    });

  if (list.length === 0) {
    seatAssignList.innerHTML = `<p class="empty-hint">Không có học sinh phù hợp. Bạn có thể tạo HS mới ở ô bên dưới.</p>`;
    return;
  }

  seatAssignList.innerHTML = "";
  list.forEach(s => {
    const existingKey = seatOfStudent.get(s.id);
    const row = document.createElement("div");
    row.className = "picker-item";
    row.innerHTML = `
      <div class="picker-item-left">
        <span>${escapeHtml(s.name)}</span>
        <span class="pill">${s.score} đ</span>
      </div>
      ${existingKey ? `<span class="picker-tag-other">${formatSeatLocation(existingKey)}</span>` : `<span class="badge-mode online">Chưa xếp</span>`}
    `;
    row.addEventListener("click", () => {
      if (activeSeatKey) {
        assignStudentToSeat(tab, activeSeatKey, s.id);
        closeSeatActionModal();
      }
    });
    seatAssignList.appendChild(row);
  });
}

function closeSeatActionModal() {
  seatActionModal.classList.add("hidden");
  activeSeatKey = null;
}

btnViewList.addEventListener("click", () => {
  const tab = getActiveTab();
  if (tab.kind !== "students") return;
  ensureSeatMap(tab).viewMode = "list";
  saveWorkspace();
  renderAll();
});

btnViewMap.addEventListener("click", () => {
  const tab = getActiveTab();
  if (tab.kind !== "students") return;
  ensureSeatMap(tab).viewMode = "map";
  saveWorkspace();
  renderAll();
});

// Fullscreen toggle for Seating Map & Student/Group List
function setPanelFullscreen(active) {
  if (!panelMain) return;
  panelMain.classList.toggle("is-fullscreen", active);
  document.body.classList.toggle("panel-fullscreen-open", active);
  btnToggleFullscreen.textContent = active ? "✕ Thu nhỏ" : "⛶ Phóng to";
  btnToggleFullscreen.classList.toggle("btn-primary", active);
  btnToggleFullscreen.classList.toggle("btn-secondary", !active);

  if (active) {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  } else {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }
}

btnToggleFullscreen.addEventListener("click", () => {
  const isNowFull = !panelMain.classList.contains("is-fullscreen");
  setPanelFullscreen(isNowFull);
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape" && panelMain.classList.contains("is-fullscreen")) {
    // Only exit fullscreen if no modal is currently open
    const anyModalOpen = document.querySelector(".modal-backdrop:not(.hidden)");
    if (!anyModalOpen) {
      setPanelFullscreen(false);
    }
  }
});

document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && panelMain.classList.contains("is-fullscreen")) {
    setPanelFullscreen(false);
  }
});

btnAutoSeat.addEventListener("click", () => {
  const tab = getActiveTab();
  if (tab.kind !== "students") return;
  const map = ensureSeatMap(tab);
  cleanStaleSeats(tab);

  const alreadySeated = new Set(Object.values(map.seats));
  const unassigned = tab.items.filter(s => !alreadySeated.has(s.id));
  if (unassigned.length === 0) {
    showWebToast("Tất cả học sinh trong tab đã có chỗ ngồi!");
    return;
  }

  let placed = 0;
  for (let col = 0; col < 4 && placed < unassigned.length; col++) {
    for (let row = 0; row < map.desksPerCol && placed < unassigned.length; row++) {
      for (let slot = 0; slot < map.seatsPerDesk && placed < unassigned.length; slot++) {
        const key = makeSeatKey(col, row, slot);
        if (!map.seats[key]) {
          map.seats[key] = unassigned[placed].id;
          placed++;
        }
      }
    }
  }

  saveWorkspace();
  renderAll();
  if (placed < unassigned.length) {
    showWebToast(`Đã xếp ${placed} HS (hết chỗ trống — hãy tăng Bàn/dãy hoặc HS/bàn nếu cần!).`);
  } else {
    showWebToast(`Đã xếp tự động ${placed} học sinh vào sơ đồ lớp!`);
  }
});

btnFlipTeacherView.addEventListener("click", () => {
  const tab = getActiveTab();
  if (tab.kind !== "students") return;
  const map = ensureSeatMap(tab);
  map.teacherAtBottom = !map.teacherAtBottom;
  saveWorkspace();
  renderAll();
});

btnClearSeats.addEventListener("click", () => {
  const tab = getActiveTab();
  if (tab.kind !== "students") return;
  if (!confirm("Bỏ tất cả học sinh khỏi sơ đồ chỗ ngồi? (Danh sách học sinh và điểm số vẫn giữ nguyên)")) return;
  ensureSeatMap(tab).seats = {};
  saveWorkspace();
  renderAll();
  showWebToast("Đã xóa toàn bộ vị trí chỗ ngồi trên sơ đồ.");
});

selDesksPerCol.addEventListener("change", () => {
  const tab = getActiveTab();
  if (tab.kind !== "students") return;
  ensureSeatMap(tab).desksPerCol = Number(selDesksPerCol.value) || 4;
  saveWorkspace();
  renderAll();
});

selSeatsPerDesk.addEventListener("change", () => {
  const tab = getActiveTab();
  if (tab.kind !== "students") return;
  ensureSeatMap(tab).seatsPerDesk = Number(selSeatsPerDesk.value) || 2;
  saveWorkspace();
  renderAll();
});

btnCloseSeatModal.addEventListener("click", closeSeatActionModal);
seatActionModal.addEventListener("click", e => {
  if (e.target === seatActionModal) closeSeatActionModal();
});

btnSeatSwapStudent.addEventListener("click", () => {
  if (activeSeatKey) openSeatActionModal(activeSeatKey, true);
});

btnSeatRemoveStudent.addEventListener("click", () => {
  const tab = getActiveTab();
  if (tab.kind !== "students" || !activeSeatKey) return;
  delete ensureSeatMap(tab).seats[activeSeatKey];
  saveWorkspace();
  renderAll();
  closeSeatActionModal();
});

inpSeatAssignSearch.addEventListener("input", renderSeatAssignList);

seatQuickCreateForm.addEventListener("submit", e => {
  e.preventDefault();
  const tab = getActiveTab();
  const name = inpSeatNewStudent.value.trim();
  if (!name || tab.kind !== "students" || !activeSeatKey) return;
  const newStudent = { id: makeId("st"), name, score: 0 };
  tab.items.push(newStudent);
  assignStudentToSeat(tab, activeSeatKey, newStudent.id);
  inpSeatNewStudent.value = "";
  closeSeatActionModal();
  showWebToast(`Đã thêm "${name}" vào ${formatSeatLocation(activeSeatKey)}`);
});

// ---------- Synchronized Random Student / Group Picker ----------

const RANDOM_SPIN_PRESETS = [1200, 2500, 4000, 6000, 8000];

function getRandomSpinDurationMs() {
  const raw = Number(workspace.randomSpinDurationMs);
  if (!Number.isFinite(raw) || raw <= 0) return 2500;
  return Math.round(Math.min(15000, Math.max(800, raw)));
}

function buildRouletteDelays(spinDurationMs) {
  const spinMs = Math.min(15000, Math.max(800, Number(spinDurationMs) || 2500));
  const count = Math.min(48, Math.max(10, Math.round(spinMs / 105)));
  const weights = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const p = i / count;
    const w = 0.38 + 2.4 * Math.pow(p, 2.2);
    weights.push(w);
    sum += w;
  }
  return weights.map(w => Math.max(25, Math.round((spinMs * w) / sum)));
}

function syncRandomDurationUI() {
  if (!selRandomSpinDuration || !inpRandomSpinCustomSec || !lblRandomSpinCustomUnit) return;
  const ms = getRandomSpinDurationMs();
  const isPreset = RANDOM_SPIN_PRESETS.includes(ms);
  if (isPreset) {
    selRandomSpinDuration.value = String(ms);
    inpRandomSpinCustomSec.classList.add("hidden");
    lblRandomSpinCustomUnit.classList.add("hidden");
  } else {
    selRandomSpinDuration.value = "custom";
    inpRandomSpinCustomSec.value = String(Math.round((ms / 1000) * 10) / 10);
    inpRandomSpinCustomSec.classList.remove("hidden");
    lblRandomSpinCustomUnit.classList.remove("hidden");
  }
}

function ensureRandomState(tab) {
  if (typeof workspace.randomNoRepeat !== "boolean") workspace.randomNoRepeat = true;
  if (typeof workspace.randomShowOverlay !== "boolean") workspace.randomShowOverlay = true;
  if (!Number.isFinite(Number(workspace.randomSpinDurationMs)) || Number(workspace.randomSpinDurationMs) < 800) {
    workspace.randomSpinDurationMs = 2500;
  }
  if (!tab) return [];
  if (!Array.isArray(tab.randomPickedIds)) tab.randomPickedIds = [];
  const validIds = new Set(tab.items.map(x => x.id));
  tab.randomPickedIds = tab.randomPickedIds.filter(id => validIds.has(id));
  return tab.randomPickedIds;
}

function findSeatLocationForStudent(tab, studentId) {
  if (!tab || tab.kind !== "students" || !tab.seatMap?.seats) return "";
  for (const [k, sid] of Object.entries(tab.seatMap.seats)) {
    if (sid === studentId) return formatSeatLocation(k);
  }
  return "";
}

function buildSpinCandidates(tab, winnerName) {
  const names = tab.items.map(x => x.name).filter(Boolean);
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  const picked = names.slice(0, 16);
  if (winnerName && !picked.includes(winnerName)) {
    if (picked.length >= 16) picked[picked.length - 1] = winnerName;
    else picked.push(winnerName);
  }
  return picked;
}

function buildPickOverlayPayload(tab, item, seatLabel, candidates = null, spinMs = null) {
  const isGroup = tab.kind === "groups";
  const detailParts = [];
  if (seatLabel) detailParts.push(seatLabel);
  detailParts.push(`Điểm hiện tại: ${item.score}`);
  if (!seatLabel) detailParts.push(isGroup ? "Mời nhóm trả lời!" : "Mời trả lời câu hỏi!");

  const hasSpin = Array.isArray(candidates) && candidates.length > 1;
  const effectiveSpinMs = hasSpin ? Math.min(15000, Math.max(800, Number(spinMs) || getRandomSpinDurationMs())) : 0;

  const payload = {
    title: isGroup ? "MỜI NHÓM TRẢ LỜI" : "MỜI TRẢ LỜI",
    name: item.name,
    message: detailParts.join(" • "),
    type: "pick",
    color: settings.situationColors.randomPick || "violet",
    duration: hasSpin
      ? effectiveSpinMs + Math.max(Number(settings.duration) || 3500, 4500)
      : Math.max(Number(settings.duration) || 3500, 5500)
  };
  if (hasSpin) {
    payload.candidates = candidates;
    payload.spinDuration = effectiveSpinMs;
  }
  return payload;
}

function renderActiveCallBanner() {
  if (!activeCallBanner) return;
  const call = workspace.activeCall;
  if (!call || call.status === "skipped") {
    activeCallBanner.classList.add("hidden");
    activeCallBanner.innerHTML = "";
    return;
  }

  const tab = workspace.tabs.find(t => t.id === call.tabId);
  const item = tab ? tab.items.find(x => x.id === call.itemId) : null;
  if (!tab || !item) {
    activeCallBanner.classList.add("hidden");
    activeCallBanner.innerHTML = "";
    return;
  }

  const isScored = call.status === "scored";
  const seatLabel = call.seatLabel || findSeatLocationForStudent(tab, item.id);
  const deltaSign = call.lastDelta > 0 ? "+" : "";

  activeCallBanner.className = `active-call-banner${isScored ? " scored" : ""}`;
  const subText = isScored
    ? `Đã chấm ${deltaSign}${call.lastDelta} đ${call.lastReason ? ` (${call.lastReason})` : ""} • Tổng: ${item.score} đ`
    : `${seatLabel ? seatLabel + " • " : ""}Tab: ${tab.name} • Điểm: ${item.score} đ`;

  const posSample = settings.quickScores.filter(v => v > 0).slice(0, 2);
  const negSample = settings.quickScores.filter(v => v < 0).slice(0, 1);
  const quickBtns = [...posSample, ...negSample];

  activeCallBanner.innerHTML = `
    <div class="active-call-info">
      <div class="active-call-title">
        <span>${isScored ? "✅" : "🎲"} ${isScored ? "Vừa chấm" : "Đang gọi"}: <strong>${escapeHtml(item.name)}</strong></span>
      </div>
      <div class="active-call-sub">${escapeHtml(subText)}</div>
    </div>
    <div class="active-call-actions">
      ${quickBtns
        .map(v => {
          const cls = v > 0 ? "add" : "sub";
          const lbl = v > 0 ? `+${v}` : `${v}`;
          return `<button type="button" class="btn-score ${cls}" data-banner-delta="${v}" title="${v > 0 ? "Cộng" : "Trừ"} ${Math.abs(v)} điểm">${lbl}</button>`;
        })
        .join("")}
      <button type="button" class="btn btn-secondary btn-sm" data-banner-open="true">Chấm / Quay tiếp</button>
      <button type="button" class="btn btn-ghost btn-sm" data-banner-close="true" title="Đóng thẻ gọi">✕</button>
    </div>
  `;

  activeCallBanner.querySelectorAll("[data-banner-delta]").forEach(btn => {
    btn.addEventListener("click", () => {
      gradeActiveCall(Number(btn.getAttribute("data-banner-delta")));
    });
  });
  activeCallBanner.querySelector("[data-banner-open]").addEventListener("click", openRandomPickerModal);
  activeCallBanner.querySelector("[data-banner-close]").addEventListener("click", clearActiveCall);
}

function renderRandomPickerModal() {
  if (!randomPickerModal) return;
  const tab = getActiveTab();
  const pickedIds = ensureRandomState(tab);
  const isGroup = tab.kind === "groups";
  const remainingCount = Math.max(0, tab.items.length - pickedIds.length);

  randomModalTitle.textContent = isGroup ? "🎲 Gọi ngẫu nhiên nhóm" : "🎲 Gọi ngẫu nhiên trả lời";
  chkRandomNoRepeat.checked = Boolean(workspace.randomNoRepeat);
  chkRandomShowOverlay.checked = Boolean(workspace.randomShowOverlay);
  syncRandomDurationUI();

  randomProgressPill.textContent = workspace.randomNoRepeat
    ? `${remainingCount}/${tab.items.length} chưa gọi`
    : `${tab.items.length} ${isGroup ? "nhóm" : "HS"}`;

  // Called chips in current round
  if (pickedIds.length > 0) {
    randomCalledWrap.classList.remove("hidden");
    randomCalledCount.textContent = `Đã gọi trong lượt (${pickedIds.length}/${tab.items.length}):`;
    randomCalledChips.innerHTML = pickedIds
      .map(id => tab.items.find(x => x.id === id))
      .filter(Boolean)
      .map(it => `<span class="random-called-chip">${escapeHtml(it.name)}</span>`)
      .join("");
  } else {
    randomCalledWrap.classList.add("hidden");
    randomCalledChips.innerHTML = "";
  }

  // Active call spotlight & grading panel
  const call = workspace.activeCall;
  const callTab = call ? workspace.tabs.find(t => t.id === call.tabId) : null;
  const callItem = callTab ? callTab.items.find(x => x.id === call.itemId) : null;

  if (call && callTab && callItem && call.status !== "skipped") {
    const seatLabel = call.seatLabel || findSeatLocationForStudent(callTab, callItem.id);
    const metaParts = [];
    if (seatLabel) metaParts.push(seatLabel);
    if (callTab.id !== tab.id) metaParts.push(`Tab: ${callTab.name}`);
    if (callTab.kind === "groups") {
      const mCount = Array.isArray(callItem.memberIds) ? callItem.memberIds.length : 0;
      metaParts.push(`${mCount} thành viên`);
    }
    metaParts.push(`Tổng điểm hiện tại: ${callItem.score} đ`);

    randomStageCard.className = "random-stage locked";
    randomStageLabel.textContent =
      call.status === "scored"
        ? "✅ Đã chấm điểm câu trả lời"
        : callTab.kind === "groups"
        ? "🎯 Mời nhóm trả lời"
        : "🎯 Mời bạn trả lời";
    randomPickedName.textContent = callItem.name;
    randomPickedMeta.textContent = metaParts.join(" • ");

    if (call.status === "scored" && Number.isFinite(call.lastDelta)) {
      const isNeg = call.lastDelta < 0;
      const sign = call.lastDelta > 0 ? "+" : "";
      randomScoreFeedback.className = `random-score-feedback${isNeg ? " neg" : ""}`;
      randomScoreFeedback.textContent = `${sign}${call.lastDelta} đ${call.lastReason ? ` (${call.lastReason})` : ""} → Tổng: ${callItem.score} đ`;
    } else {
      randomScoreFeedback.classList.add("hidden");
    }

    btnSpinRandom.textContent = "🎲 Quay gọi bạn tiếp theo";
    btnResendCallOverlay.classList.remove("hidden");
    randomGradePanel.classList.remove("hidden");
    renderRandomGradeButtons();
  } else {
    randomStageCard.className = "random-stage";
    randomStageLabel.textContent = "Sẵn sàng quay chọn";
    randomPickedName.textContent = tab.items.length === 0
      ? "Chưa có học sinh/nhóm nào"
      : `Bấm "Quay gọi ngẫu nhiên"`;
    randomPickedMeta.textContent = "Tự động đồng bộ giữa Laptop, Điện thoại và màn hình chiếu PowerPoint";
    randomScoreFeedback.classList.add("hidden");
    btnSpinRandom.textContent = "🎲 Quay gọi ngẫu nhiên";
    btnResendCallOverlay.classList.add("hidden");
    randomGradePanel.classList.add("hidden");
  }
}

function renderRandomGradeButtons() {
  const posValues = settings.quickScores.filter(v => v > 0);
  const negValues = settings.quickScores.filter(v => v < 0);

  randomPosScores.innerHTML = "";
  const effectivePos = posValues.length > 0 ? posValues : [1, 2];
  effectivePos.forEach(val => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-score add";
    btn.textContent = `+${val}`;
    btn.addEventListener("click", () => gradeActiveCall(val));
    randomPosScores.appendChild(btn);
  });

  randomNegScores.innerHTML = "";
  negValues.forEach(val => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-score sub";
    btn.textContent = `${val}`;
    btn.addEventListener("click", () => gradeActiveCall(val));
    randomNegScores.appendChild(btn);
  });

  const btnCustom = document.createElement("button");
  btnCustom.type = "button";
  btnCustom.className = "btn-score custom";
  btnCustom.textContent = "±";
  btnCustom.title = "Nhập số điểm tùy chỉnh";
  btnCustom.addEventListener("click", () => {
    const call = workspace.activeCall;
    if (!call) return;
    const input = prompt(`Nhập số điểm cộng/trừ cho "${call.itemName}" (VD: 2, 5, hoặc -2):`, "2");
    if (input === null) return;
    const val = Number(input.trim().replace(",", "."));
    if (!Number.isFinite(val) || val === 0) {
      showWebToast("Vui lòng nhập một số khác 0.");
      return;
    }
    gradeActiveCall(val);
  });
  randomNegScores.appendChild(btnCustom);

  const btnSkip = document.createElement("button");
  btnSkip.id = "btnRandomSkip";
  btnSkip.type = "button";
  btnSkip.className = "btn btn-secondary btn-sm";
  btnSkip.textContent = "⏭ Bỏ qua";
  btnSkip.addEventListener("click", skipActiveCall);
  randomNegScores.appendChild(btnSkip);
}

function openRandomPickerModal() {
  if (!randomPickerModal) return;
  renderRandomPickerModal();
  randomPickerModal.classList.remove("hidden");
}

function closeRandomPickerModal() {
  if (randomSpinTimer) {
    clearTimeout(randomSpinTimer);
    randomSpinTimer = null;
  }
  isRandomSpinning = false;
  if (btnSpinRandom) btnSpinRandom.disabled = false;
  if (randomPickerModal) randomPickerModal.classList.add("hidden");
}

function spinRandomPicker() {
  if (isRandomSpinning) return;
  const tab = getActiveTab();
  if (!tab || tab.items.length === 0) {
    showWebToast("Danh sách đang trống — hãy thêm học sinh/nhóm trước!");
    return;
  }

  const pickedIds = ensureRandomState(tab);
  let pool = workspace.randomNoRepeat
    ? tab.items.filter(x => !pickedIds.includes(x.id))
    : [...tab.items];

  if (pool.length === 0) {
    tab.randomPickedIds = [];
    pool = [...tab.items];
    showWebToast("🎉 Đã gọi hết cả danh sách — bắt đầu lượt mới!");
  }

  const winner = pool[Math.floor(Math.random() * pool.length)];
  const seatLabel = findSeatLocationForStudent(tab, winner.id);
  const candidates = buildSpinCandidates(tab, winner.name);
  const spinMs = getRandomSpinDurationMs();
  const delays = buildRouletteDelays(spinMs);
  const totalSpinMs = delays.reduce((a, b) => a + b, 0);

  if (workspace.randomShowOverlay) {
    sendOverlayNotification(buildPickOverlayPayload(tab, winner, seatLabel, candidates, spinMs));
  }

  isRandomSpinning = true;
  btnSpinRandom.disabled = true;
  btnResendCallOverlay.classList.add("hidden");
  randomGradePanel.classList.add("hidden");
  randomScoreFeedback.classList.add("hidden");
  randomStageCard.className = "random-stage spinning";
  randomStageLabel.textContent = "🎲 Đang quay chọn ngẫu nhiên...";
  randomPickedMeta.textContent = `Đang quay... còn ${(totalSpinMs / 1000).toFixed(1)}s`;

  let step = 0;
  let elapsedMs = 0;
  let lastIdx = -1;

  const pickPreviewName = avoidWinner => {
    if (candidates.length === 0) return winner.name;
    for (let t = 0; t < 8; t++) {
      const idx = Math.floor(Math.random() * candidates.length);
      if (candidates.length > 1 && idx === lastIdx) continue;
      if (avoidWinner && candidates.length > 2 && candidates[idx] === winner.name) continue;
      lastIdx = idx;
      return candidates[idx];
    }
    lastIdx = (lastIdx + 1) % candidates.length;
    return candidates[lastIdx];
  };

  const tick = () => {
    if (step >= delays.length) {
      isRandomSpinning = false;
      btnSpinRandom.disabled = false;
      randomSpinTimer = null;

      const updatedPicked = ensureRandomState(tab);
      if (!updatedPicked.includes(winner.id)) {
        updatedPicked.push(winner.id);
      }

      workspace.activeCall = {
        id: makeId("call"),
        tabId: tab.id,
        itemId: winner.id,
        itemName: winner.name,
        tabName: tab.name,
        tabKind: tab.kind,
        seatLabel,
        calledAt: Date.now(),
        status: "waiting",
        lastDelta: null,
        lastReason: "",
        scoreAtCall: winner.score
      };

      if (navigator.vibrate) {
        try { navigator.vibrate([25, 40, 35]); } catch {}
      }

      saveWorkspace();
      renderAll();
      return;
    }

    const isDramatic = step >= delays.length * 0.7;
    if (isDramatic) {
      randomStageCard.classList.add("dramatic-final");
      randomStageLabel.textContent = "🔥 Sắp dừng lại rồi...";
    }

    const remSec = Math.max(0.1, (totalSpinMs - elapsedMs) / 1000).toFixed(1);
    randomPickedMeta.textContent = isDramatic
      ? `Hồi hộp... còn ${remSec}s`
      : `Đang quay... còn ${remSec}s`;

    const isLastStep = step === delays.length - 1;
    randomPickedName.textContent = pickPreviewName(isLastStep);
    const waitMs = delays[step++];
    elapsedMs += waitMs;
    randomSpinTimer = setTimeout(tick, waitMs);
  };

  tick();
}

function gradeActiveCall(delta) {
  const call = workspace.activeCall;
  if (!call || !Number.isFinite(delta) || delta === 0) return;

  const customReason = inpRandomReason ? inpRandomReason.value.trim() : "";
  const fallbackReason = delta > 0 ? "Trả lời đúng" : "Chưa chính xác";
  const reasonOverride = customReason || fallbackReason;

  changeScore(call.itemId, delta, {
    tabId: call.tabId,
    reasonOverride
  });
}

function skipActiveCall() {
  if (!workspace.activeCall) return;
  workspace.activeCall.status = "skipped";
  saveWorkspace();
  renderAll();
  showWebToast("Đã bỏ qua lượt chấm điểm.");
}

function clearActiveCall() {
  workspace.activeCall = null;
  saveWorkspace();
  renderAll();
}

if (btnRandomPick) {
  btnRandomPick.addEventListener("click", openRandomPickerModal);
}
if (btnCloseRandomModal) {
  btnCloseRandomModal.addEventListener("click", closeRandomPickerModal);
}
if (randomPickerModal) {
  randomPickerModal.addEventListener("click", e => {
    if (e.target === randomPickerModal) closeRandomPickerModal();
  });
}
if (btnSpinRandom) {
  btnSpinRandom.addEventListener("click", spinRandomPicker);
}
if (btnResendCallOverlay) {
  btnResendCallOverlay.addEventListener("click", () => {
    const call = workspace.activeCall;
    if (!call) return;
    const tab = workspace.tabs.find(t => t.id === call.tabId);
    const item = tab ? tab.items.find(x => x.id === call.itemId) : null;
    if (!tab || !item) return;
    const seatLabel = call.seatLabel || findSeatLocationForStudent(tab, item.id);
    sendOverlayNotification(buildPickOverlayPayload(tab, item, seatLabel, null));
    showWebToast(`Đã hiện lại "${item.name}" lên màn hình chiếu!`);
  });
}
if (chkRandomNoRepeat) {
  chkRandomNoRepeat.addEventListener("change", () => {
    workspace.randomNoRepeat = chkRandomNoRepeat.checked;
    saveWorkspace();
    renderRandomPickerModal();
  });
}
if (chkRandomShowOverlay) {
  chkRandomShowOverlay.addEventListener("change", () => {
    workspace.randomShowOverlay = chkRandomShowOverlay.checked;
    saveWorkspace();
  });
}
if (selRandomSpinDuration) {
  selRandomSpinDuration.addEventListener("change", () => {
    if (selRandomSpinDuration.value === "custom") {
      inpRandomSpinCustomSec.classList.remove("hidden");
      lblRandomSpinCustomUnit.classList.remove("hidden");
      inpRandomSpinCustomSec.focus();
      const customSec = Number(inpRandomSpinCustomSec.value);
      const ms = Number.isFinite(customSec) && customSec >= 0.8
        ? Math.round(Math.min(15, customSec) * 1000)
        : 5000;
      workspace.randomSpinDurationMs = ms;
    } else {
      inpRandomSpinCustomSec.classList.add("hidden");
      lblRandomSpinCustomUnit.classList.add("hidden");
      workspace.randomSpinDurationMs = Number(selRandomSpinDuration.value) || 2500;
    }
    saveWorkspace();
    showWebToast(`Đã chỉnh thời gian quay: ${(getRandomSpinDurationMs() / 1000).toFixed(1).replace(/\.0$/, "")} giây`);
  });
}
if (inpRandomSpinCustomSec) {
  inpRandomSpinCustomSec.addEventListener("change", () => {
    const sec = Number(String(inpRandomSpinCustomSec.value).replace(",", "."));
    if (!Number.isFinite(sec)) {
      syncRandomDurationUI();
      return;
    }
    const clampedSec = Math.min(15, Math.max(0.8, sec));
    inpRandomSpinCustomSec.value = String(Math.round(clampedSec * 10) / 10);
    workspace.randomSpinDurationMs = Math.round(clampedSec * 1000);
    saveWorkspace();
    showWebToast(`Đã chỉnh thời gian quay: ${clampedSec.toFixed(1).replace(/\.0$/, "")} giây`);
  });
}
if (btnResetRandomPool) {
  btnResetRandomPool.addEventListener("click", () => {
    const tab = getActiveTab();
    tab.randomPickedIds = [];
    saveWorkspace();
    renderRandomPickerModal();
    showWebToast(`Đã làm mới lượt gọi cho tab "${tab.name}"!`);
  });
}
document.querySelectorAll(".random-reason-tag").forEach(btn => {
  btn.addEventListener("click", () => {
    if (inpRandomReason) {
      inpRandomReason.value = btn.getAttribute("data-random-reason") || "";
    }
  });
});

// ---------- PWA Service Worker, Install Prompt & Mobile Bottom Nav ----------

if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

function isIosSafari() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.navigator.standalone;
}

if (isIosSafari() && btnInstallPwa) {
  btnInstallPwa.classList.remove("hidden");
}

window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (btnInstallPwa) btnInstallPwa.classList.remove("hidden");
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  if (btnInstallPwa) btnInstallPwa.classList.add("hidden");
  showWebToast("Đã cài ScoreOverlay thành ứng dụng!");
});

if (btnInstallPwa) {
  btnInstallPwa.addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      try { await deferredInstallPrompt.userChoice; } catch {}
      deferredInstallPrompt = null;
      btnInstallPwa.classList.add("hidden");
    } else if (isIosSafari()) {
      alert("Để cài thành App trên iPhone/iPad:\n1. Bấm nút Chia sẻ (biểu tượng mũi tên lên □↑) ở thanh dưới Safari.\n2. Chọn 'Thêm vào Màn hình chính' (Add to Home Screen).");
    } else {
      showWebToast("Mở menu trình duyệt → chọn 'Cài đặt ứng dụng' / 'Thêm vào màn hình chính'.");
    }
  });
}

if (btnMobileSettingsToggle && settingsBar) {
  btnMobileSettingsToggle.addEventListener("click", () => {
    const isOpen = settingsBar.classList.toggle("mobile-open");
    btnMobileSettingsToggle.classList.toggle("btn-primary", isOpen);
    btnMobileSettingsToggle.classList.toggle("btn-secondary", !isOpen);
  });
}

if (btnMobileComposeToggle && mobileComposeWrap) {
  btnMobileComposeToggle.addEventListener("click", () => {
    const isOpen = mobileComposeWrap.classList.toggle("mobile-open");
    btnMobileComposeToggle.textContent = isOpen ? "✕ Đóng thêm HS & Lý do" : "＋ Thêm HS & Lý do ▾";
  });
}

function setMobileBottomTab(tabName) {
  const isRank = tabName === "rank";
  document.body.classList.toggle("mob-view-rank", isRank);
  if (mobileBottomNav) {
    mobileBottomNav.querySelectorAll("[data-mob-tab]").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-mob-tab") === tabName);
    });
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

if (mobileBottomNav) {
  mobileBottomNav.querySelectorAll("[data-mob-tab]").forEach(btn => {
    btn.addEventListener("click", () => setMobileBottomTab(btn.getAttribute("data-mob-tab")));
  });
}

if (btnMobVoice) {
  btnMobVoice.addEventListener("click", () => {
    setMobileBottomTab("score");
    startVoiceSearch();
  });
}

if (btnMobTheme) {
  btnMobTheme.addEventListener("click", openCustomizeModal);
}

if (btnMobConnect) {
  btnMobConnect.addEventListener("click", openConnectModal);
}

// Init
applySettingsToUI();
renderAll();
checkLocalOverlayStatus();
setInterval(checkLocalOverlayStatus, 6000);
