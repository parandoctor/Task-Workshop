/* ============================================
   🍅 番茄任务坊 - 多功能番茄钟 + 任务看板
   ============================================ */

// ===== 状态 =====
let tasks = [];
let currentFilter = 'all';

// 番茄钟状态
const STATE_IDLE = 'idle';
const STATE_RUNNING = 'running';
const STATE_PAUSED = 'paused';
const STATE_BREAK = 'break';

let timer = {
    state: STATE_IDLE,
    mode: 'focus',          // 'focus' | 'break'
    focusMinutes: 25,
    breakMinutes: 5,
    timeLeft: 25 * 60,      // 秒
    totalSeconds: 25 * 60,
    intervalId: null,
    currentTaskId: null,     // 关联的任务 ID
    completedToday: 0,
};

// ===== DOM 引用 =====
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

const taskListEl = $('#taskList');
const taskInput = $('#taskInput');
const taskPriority = $('#taskPriority');
const addBtn = $('#addTaskBtn');
const filterBtns = $$('.filter-btn');

const timerValue = $('#timerValue');
const timerLabel = $('#timerLabel');
const progressRing = $('#progressRing');
const timerCircle = $('#timerCircle');
const startBtn = $('#startBtn');
const pauseBtn = $('#pauseBtn');
const resetBtn = $('#resetBtn');
const focusTimeInput = $('#focusTime');
const breakTimeInput = $('#breakTime');
const pomodoroCountEl = $('#pomodoroCount');
const totalCountEl = $('#totalCount');
const activeCountEl = $('#activeCount');
const doneCountEl = $('#doneCount');
const currentTaskBadge = $('#currentTaskBadge');
const currentTaskName = $('#currentTaskName');

const CIRCUMFERENCE = 2 * Math.PI * 100; // ≈ 628.32

// ===== 本地存储 =====
const STORAGE_KEY = 'pomodoro_tasks';
const STATS_KEY = 'pomodoro_stats';

function loadState() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) tasks = JSON.parse(saved);
    } catch (_) { tasks = []; }

    try {
        const stats = JSON.parse(localStorage.getItem(STATS_KEY));
        if (stats) {
            const today = new Date().toDateString();
            if (stats.date === today) {
                timer.completedToday = stats.count || 0;
            } else {
                timer.completedToday = 0;
                localStorage.setItem(STATS_KEY, JSON.stringify({ date: today, count: 0 }));
            }
        }
    } catch (_) { /* ignore */ }
}

function saveTasks() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

function saveStats() {
    localStorage.setItem(STATS_KEY, JSON.stringify({
        date: new Date().toDateString(),
        count: timer.completedToday,
    }));
}

// ===== 任务操作 =====
function addTask(text, priority) {
    const task = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        text: text.trim(),
        priority: priority || 'medium',
        done: false,
        createdAt: Date.now(),
        completedAt: null,
    };
    tasks.unshift(task);
    saveTasks();
    renderTasks();
    updateStats();
}

function deleteTask(id) {
    if (timer.currentTaskId === id) {
        detachTaskFromTimer();
    }
    tasks = tasks.filter(t => t.id !== id);
    saveTasks();
    renderTasks();
    updateStats();
}

function toggleDone(id) {
    const task = tasks.find(t => t.id === id);
    if (!task) return;
    task.done = !task.done;
    task.completedAt = task.done ? Date.now() : null;
    // 已完成的任务移到列表末尾
    if (task.done) {
        const idx = tasks.indexOf(task);
        tasks.splice(idx, 1);
        tasks.push(task);
    }
    saveTasks();
    renderTasks();
    updateStats();
}

function getFilteredTasks() {
    switch (currentFilter) {
        case 'active': return tasks.filter(t => !t.done);
        case 'done': return tasks.filter(t => t.done);
        case 'high': return tasks.filter(t => t.priority === 'high' && !t.done);
        default: return tasks;
    }
}

// ===== 渲染 =====
function renderTasks() {
    const filtered = getFilteredTasks();
    if (filtered.length === 0) {
        taskListEl.innerHTML = `<div class="empty-msg">✨ 暂无任务，添加一个开始吧</div>`;
        return;
    }

    taskListEl.innerHTML = filtered.map(t => {
        const priorityMap = { low: '○', medium: '◐', high: '●' };
        const isFocused = timer.currentTaskId === t.id && timer.state !== STATE_IDLE;
        return `
            <div class="task-card ${t.done ? 'done' : ''}" data-id="${t.id}">
                <button class="task-check" data-action="toggle" title="标记完成">${t.done ? '✓' : ''}</button>
                <span class="task-priority" title="${t.priority}">${priorityMap[t.priority] || '◐'}</span>
                <span class="task-text">${escapeHtml(t.text)}</span>
                <div class="task-actions">
                    <button class="btn-focus" data-action="focus" ${t.done || isFocused ? 'disabled' : ''}>
                        ${isFocused ? '⏳ 专注中' : '🎯 开始专注'}
                    </button>
                    <button class="btn-delete" data-action="delete" title="删除">✕</button>
                </div>
            </div>
        `;
    }).join('');
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function updateStats() {
    const total = tasks.length;
    const active = tasks.filter(t => !t.done).length;
    const done = tasks.filter(t => t.done).length;
    totalCountEl.textContent = total;
    activeCountEl.textContent = active;
    doneCountEl.textContent = done;
    pomodoroCountEl.textContent = timer.completedToday;
}

// ===== 番茄钟逻辑 =====
function formatTime(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
}

function updateTimerDisplay() {
    timerValue.textContent = formatTime(timer.timeLeft);
    const progress = timer.totalSeconds > 0
        ? ((timer.totalSeconds - timer.timeLeft) / timer.totalSeconds) * CIRCUMFERENCE
        : 0;
    progressRing.style.strokeDashoffset = CIRCUMFERENCE - progress;

    // 更新标签和颜色
    if (timer.state === STATE_IDLE) {
        timerLabel.textContent = timer.mode === 'focus' ? '准备专注' : '准备休息';
        timerCircle.className = 'timer-circle';
    } else if (timer.mode === 'focus') {
        timerLabel.textContent = timer.state === STATE_PAUSED ? '已暂停' : '专注中';
        timerCircle.className = 'timer-circle';
    } else {
        timerLabel.textContent = timer.state === STATE_PAUSED ? '已暂停' : '休息中';
        timerCircle.className = 'timer-circle timer-break';
    }
}

function attachTaskToTimer(taskId) {
    timer.currentTaskId = taskId;
    const task = tasks.find(t => t.id === taskId);
    if (task) {
        currentTaskName.textContent = task.text;
        currentTaskBadge.style.display = 'block';
    }
    renderTasks();
}

function detachTaskFromTimer() {
    timer.currentTaskId = null;
    currentTaskBadge.style.display = 'none';
    currentTaskName.textContent = '';
    renderTasks();
}

function startTimer(taskId) {
    if (timer.state === STATE_RUNNING) return;

    // 如果有关联任务，先清除旧的专注按钮状态
    if (taskId) {
        attachTaskToTimer(taskId);
    }

    // 如果是从暂停恢复，不需要重置时间
    if (timer.state !== STATE_PAUSED) {
        timer.mode = 'focus';
        timer.focusMinutes = parseInt(focusTimeInput.value) || 25;
        timer.timeLeft = timer.focusMinutes * 60;
        timer.totalSeconds = timer.timeLeft;
    }

    timer.state = STATE_RUNNING;
    updateButtons();
    updateTimerDisplay();

    if (timer.intervalId) clearInterval(timer.intervalId);
    timer.intervalId = setInterval(tick, 1000);
}

function pauseTimer() {
    if (timer.state !== STATE_RUNNING) return;
    timer.state = STATE_PAUSED;
    clearInterval(timer.intervalId);
    timer.intervalId = null;
    updateButtons();
    updateTimerDisplay();
}

function resetTimer() {
    clearInterval(timer.intervalId);
    timer.intervalId = null;
    timer.state = STATE_IDLE;
    timer.mode = 'focus';
    timer.focusMinutes = parseInt(focusTimeInput.value) || 25;
    timer.timeLeft = timer.focusMinutes * 60;
    timer.totalSeconds = timer.timeLeft;
    detachTaskFromTimer();
    updateButtons();
    updateTimerDisplay();
}

function tick() {
    if (timer.timeLeft <= 0) {
        clearInterval(timer.intervalId);
        timer.intervalId = null;
        onTimerComplete();
        return;
    }
    timer.timeLeft--;
    updateTimerDisplay();
}

function onTimerComplete() {
    if (timer.mode === 'focus') {
        // 专注完成
        timer.completedToday++;
        saveStats();
        updateStats();
        showNotification('🍅 专注完成！休息一下吧');

        // 自动进入休息
        timer.mode = 'break';
        timer.breakMinutes = parseInt(breakTimeInput.value) || 5;
        timer.timeLeft = timer.breakMinutes * 60;
        timer.totalSeconds = timer.timeLeft;
        timer.state = STATE_IDLE;
        updateButtons();
        updateTimerDisplay();
        timerCircle.className = 'timer-circle timer-break';
    } else {
        // 休息完成
        showNotification('⏰ 休息结束！开始新的专注');
        timer.mode = 'focus';
        timer.focusMinutes = parseInt(focusTimeInput.value) || 25;
        timer.timeLeft = timer.focusMinutes * 60;
        timer.totalSeconds = timer.timeLeft;
        timer.state = STATE_IDLE;
        updateButtons();
        updateTimerDisplay();
        timerCircle.className = 'timer-circle';
    }
}

function showNotification(msg) {
    // 浏览器通知
    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('🍅 番茄任务坊', { body: msg });
    }

    // 尝试播放提示音（使用 Web Audio API 生成简单提示音）
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = 880;
        osc.type = 'sine';
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.6);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.6);

        // 再响一声
        setTimeout(() => {
            const ctx2 = new (window.AudioContext || window.webkitAudioContext)();
            const osc2 = ctx2.createOscillator();
            const gain2 = ctx2.createGain();
            osc2.connect(gain2);
            gain2.connect(ctx2.destination);
            osc2.frequency.value = 1108.73;
            osc2.type = 'sine';
            gain2.gain.setValueAtTime(0.3, ctx2.currentTime);
            gain2.gain.exponentialRampToValueAtTime(0.01, ctx2.currentTime + 0.5);
            osc2.start(ctx2.currentTime);
            osc2.stop(ctx2.currentTime + 0.5);
        }, 200);
    } catch (_) { /* ignore */ }
}

function updateButtons() {
    const isRunning = timer.state === STATE_RUNNING;
    const isPaused = timer.state === STATE_PAUSED;
    const isIdle = timer.state === STATE_IDLE;

    startBtn.disabled = isRunning;
    startBtn.textContent = isPaused ? '▶ 继续' : '▶ 开始';
    pauseBtn.disabled = !isRunning && !isPaused;
    pauseBtn.textContent = isRunning ? '⏸ 暂停' : '⏸ 暂停';
    resetBtn.disabled = false;
}

// ===== 事件绑定 =====
// 添加任务
addBtn.addEventListener('click', () => {
    const text = taskInput.value.trim();
    if (!text) return;
    addTask(text, taskPriority.value);
    taskInput.value = '';
    taskInput.focus();
});

taskInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addBtn.click();
});

// 任务列表事件委托（toggle / delete / focus）
taskListEl.addEventListener('click', (e) => {
    const card = e.target.closest('.task-card');
    if (!card) return;
    const id = card.dataset.id;
    const action = e.target.dataset.action;

    if (action === 'toggle') toggleDone(id);
    else if (action === 'delete') deleteTask(id);
    else if (action === 'focus') startFocusFromTask(id);
});

function startFocusFromTask(taskId) {
    if (timer.state === STATE_RUNNING) return;
    const task = tasks.find(t => t.id === taskId);
    if (!task || task.done) return;

    // 如果计时器正在暂停或空闲，更新时间和模式
    timer.focusMinutes = parseInt(focusTimeInput.value) || 25;
    timer.timeLeft = timer.focusMinutes * 60;
    timer.totalSeconds = timer.timeLeft;
    timer.mode = 'focus';
    timerCircle.className = 'timer-circle';

    startTimer(taskId);
}

// 番茄钟按钮
startBtn.addEventListener('click', () => {
    if (timer.state === STATE_PAUSED) {
        startTimer(timer.currentTaskId);
    } else {
        startTimer(timer.currentTaskId);
    }
});

pauseBtn.addEventListener('click', pauseTimer);
resetBtn.addEventListener('click', resetTimer);

// 时间设置变更 - 空闲时才生效
focusTimeInput.addEventListener('change', () => {
    if (timer.state === STATE_IDLE) {
        timer.focusMinutes = parseInt(focusTimeInput.value) || 25;
        timer.timeLeft = timer.focusMinutes * 60;
        timer.totalSeconds = timer.timeLeft;
        updateTimerDisplay();
    }
});

breakTimeInput.addEventListener('change', () => {
    if (timer.state === STATE_IDLE) {
        timer.breakMinutes = parseInt(breakTimeInput.value) || 5;
    }
});

// 筛选
filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        filterBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentFilter = btn.dataset.filter;
        renderTasks();
    });
});

// ===== 初始化 =====
loadState();
renderTasks();
updateStats();

// 初始化计时器显示
timer.focusMinutes = parseInt(focusTimeInput.value) || 25;
timer.timeLeft = timer.focusMinutes * 60;
timer.totalSeconds = timer.timeLeft;
updateTimerDisplay();
updateButtons();

// 请求通知权限
if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
}
