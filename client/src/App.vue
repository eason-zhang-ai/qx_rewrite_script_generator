<template>
  <div class="app-container">
    <header class="app-header">
      <div class="header-left">
        <div class="app-mark" aria-hidden="true">QX</div>
        <div>
          <h1 class="app-title">Rewrite Studio</h1>
          <span class="subtitle">Quantumult X 脚本工作台</span>
        </div>
      </div>
      <div class="header-right">
        <div :class="['connection-pill', { unconfigured: !activeConfig }]">
          <span class="status-dot"></span>
          {{ activeConfig ? `当前模型 · ${activeConfig.model}` : '尚未配置模型' }}
        </div>
        <el-dropdown trigger="click" @command="setThemePreference">
          <el-button class="theme-button" circle :aria-label="`切换主题（当前：${themeLabel}）`">
            <el-icon><component :is="themeIcon" /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="system" :class="{ 'theme-option-active': themePreference === 'system' }">
                <el-icon><Monitor /></el-icon>跟随系统
              </el-dropdown-item>
              <el-dropdown-item command="light" :class="{ 'theme-option-active': themePreference === 'light' }">
                <el-icon><Sunny /></el-icon>浅色
              </el-dropdown-item>
              <el-dropdown-item command="dark" :class="{ 'theme-option-active': themePreference === 'dark' }">
                <el-icon><Moon /></el-icon>深色
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button class="settings-button" circle aria-label="打开设置" @click="showSettings = true">
          <el-icon><Setting /></el-icon>
        </el-button>
      </div>
    </header>

    <!-- Main Content -->
    <main class="app-main">
      <!-- Left Panel - Task List -->
      <aside class="task-panel">
        <TaskList
          :tasks="tasks"
          :active-task-id="activeTaskId"
          @select="selectTask"
          @rename="renameTask"
          @archive="archiveTask"
          @delete="deleteTask"
          @new="createNewTask"
        />
      </aside>

      <!-- Right Panel - Work Area -->
      <section class="work-area">
        <WorkArea
          :task="activeTask"
          :is-generating="isGenerating"
          :output="output"
          :chat-reply="chatReply"
          @generate="handleGenerate"
          @chat="handleChat"
          @stop="stopGeneration"
          @update-input="updateInput"
        />
      </section>
    </main>

    <footer class="app-footer">
      <span><span class="footer-dot"></span>{{ activeConfig ? `当前配置 · ${activeConfig.name}` : 'API 待配置' }}</span>
      <span v-if="activeTemplate">模板 · {{ activeTemplate.name }}</span>
      <span class="privacy-note">本地项目与配置保存在此设备；生成内容将发送至所选 API</span>
    </footer>

    <!-- Settings Dialog -->
    <SettingsDialog
      v-model:visible="showSettings"
      :configs="apiConfigs"
      :templates="promptTemplates"
      :active-config="activeConfig"
      :active-template="activeTemplate"
      @config-change="loadConfigs"
      @template-change="loadTemplates"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { Setting, Monitor, Moon, Sunny } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import TaskList from './components/TaskList.vue'
import WorkArea from './components/WorkArea.vue'
import SettingsDialog from './components/SettingsDialog.vue'
import { getApiConfigs, getActiveConfig } from './api/api-config'
import { getPromptTemplates, getActiveTemplate } from './api/prompt-template'
import { getTasks, createTask, updateTask, deleteTask as deleteTaskApi, renameTask as renameTaskApi, archiveTask as archiveTaskApi } from './api/tasks'
import { generateScript, continueConversation } from './api/generate'
import { initStorage } from './utils/storage'

// State
const tasks = ref([])
const activeTaskId = ref(null)
const apiConfigs = ref([])
const promptTemplates = ref([])
const activeConfig = ref(null)
const activeTemplate = ref(null)
const showSettings = ref(false)
const isGenerating = ref(false)
const output = ref('')
const chatReply = ref('')
const themePreference = ref(localStorage.getItem('qx_theme_preference') || 'system')
let systemThemeQuery
let activeRequestController

// Computed
const activeTask = computed(() => {
  if (!activeTaskId.value) return null
  return tasks.value.find(t => t.id === activeTaskId.value) || null
})
const themeIcon = computed(() => ({ system: Monitor, light: Sunny, dark: Moon })[themePreference.value] || Monitor)
const themeLabel = computed(() => ({ system: '跟随系统', light: '浅色', dark: '深色' })[themePreference.value] || '跟随系统')

// Methods
async function loadTasks() {
  try {
    const data = getTasks()
    tasks.value = data
    if (!activeTaskId.value && data.length > 0) {
      activeTaskId.value = data[0].id
    }
  } catch (err) {
    console.error('Failed to load tasks:', err)
  }
}

async function loadConfigs() {
  try {
    apiConfigs.value = getApiConfigs()
    activeConfig.value = getActiveConfig()
  } catch (err) {
    console.error('Failed to load configs:', err)
  }
}

async function loadTemplates() {
  try {
    promptTemplates.value = getPromptTemplates()
    activeTemplate.value = getActiveTemplate()
  } catch (err) {
    console.error('Failed to load templates:', err)
  }
}

function selectTask(id) {
  activeTaskId.value = id
  output.value = activeTask.value?.output_script || ''
  chatReply.value = ''
}

function replaceTaskInMemory(task) {
  const index = tasks.value.findIndex(item => item.id === task.id)
  if (index !== -1) {
    tasks.value[index] = task
  } else {
    tasks.value.unshift(task)
  }
}

function applyTheme() {
  const useDarkTheme = themePreference.value === 'dark' ||
    (themePreference.value === 'system' && systemThemeQuery?.matches)
  document.documentElement.dataset.theme = useDarkTheme ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', useDarkTheme ? '#111318' : '#f5f5f7')
}

function setThemePreference(preference) {
  themePreference.value = preference
  localStorage.setItem('qx_theme_preference', preference)
  applyTheme()
}

function stopGeneration() {
  activeRequestController?.abort()
}

function isAbortedRequest(error) {
  return error?.name === 'AbortError'
}

async function createNewTask() {
  try {
    const task = await createTask({ name: `新任务 ${new Date().toLocaleString()}` })
    tasks.value.unshift(task)
    activeTaskId.value = task.id
    output.value = ''
  } catch (err) {
    console.error('Failed to create task:', err)
  }
}

async function renameTask(id, name) {
  try {
    const updated = await renameTaskApi(id, name)
    const index = tasks.value.findIndex(t => t.id === id)
    if (index !== -1) {
      tasks.value[index] = updated
    }
  } catch (err) {
    console.error('Failed to rename task:', err)
  }
}

async function archiveTask(id, archived) {
  try {
    const updated = await archiveTaskApi(id, archived)
    const index = tasks.value.findIndex(t => t.id === id)
    if (index !== -1) {
      tasks.value[index] = updated
    }
  } catch (err) {
    console.error('Failed to archive task:', err)
  }
}

async function deleteTask(id) {
  try {
    await deleteTaskApi(id)
    tasks.value = tasks.value.filter(t => t.id !== id)
    if (activeTaskId.value === id) {
      activeTaskId.value = tasks.value[0]?.id || null
    }
  } catch (err) {
    console.error('Failed to delete task:', err)
  }
}

async function updateInput(inputData) {
  if (activeTask.value) {
    const index = tasks.value.findIndex(t => t.id === activeTaskId.value)
    if (index !== -1) {
      try {
        const updated = await updateTask(activeTaskId.value, { input_data: inputData })
        Object.assign(tasks.value[index], updated)
      } catch (err) {
        console.error('Failed to persist task input:', err)
      }
    }
  }
}

async function handleGenerate(inputData) {
  if (!activeConfig.value) {
    alert('请先在设置中配置 API')
    return
  }

  isGenerating.value = true
  output.value = ''
  const controller = new AbortController()
  activeRequestController = controller

  try {
    await generateScript(inputData, activeTaskId.value, (chunk) => {
      output.value += chunk
    }, (task) => {
      replaceTaskInMemory(task)
      if (activeTaskId.value === task.id) {
        output.value = task.output_script
      }
    }, controller.signal)
  } catch (err) {
    if (isAbortedRequest(err)) {
      ElMessage.info('已停止生成')
    } else {
      output.value = `错误: ${err.message}`
    }
  } finally {
    if (activeRequestController === controller) activeRequestController = null
    isGenerating.value = false
  }
}

async function handleChat(message) {
  const taskId = activeTaskId.value
  if (!taskId) {
    alert('请先创建或选择一个项目')
    return
  }

  isGenerating.value = true
  output.value = ''
  chatReply.value = ''
  const controller = new AbortController()
  activeRequestController = controller

  try {
    await continueConversation(taskId, message, (task) => {
      replaceTaskInMemory(task)
    }, (chunk) => {
      if (activeTaskId.value === taskId) {
        output.value += chunk
        chatReply.value += chunk
      }
    }, (task) => {
      replaceTaskInMemory(task)
      if (activeTaskId.value === taskId) {
        output.value = task.output_script
      }
      chatReply.value = ''
    }, controller.signal)
  } catch (err) {
    if (isAbortedRequest(err)) {
      ElMessage.info('已停止生成')
    } else if (activeTaskId.value === taskId) {
      output.value = `错误: ${err.message}`
    }
  } finally {
    if (activeRequestController === controller) activeRequestController = null
    chatReply.value = ''
    isGenerating.value = false
  }
}

// Initialize
onMounted(async () => {
  systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)')
  systemThemeQuery.addEventListener('change', applyTheme)
  applyTheme()
  initStorage() // 初始化本地存储
  await loadConfigs()
  await loadTemplates()
  await loadTasks()
})

onBeforeUnmount(() => {
  systemThemeQuery?.removeEventListener('change', applyTheme)
})
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body, #app {
  height: 100%;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}

body { background: var(--app-background); }

:root {
  color: #1d1d1f;
  background: #f5f5f7;
  font-synthesis: none;
  --apple-blue: #0071e3;
  --apple-blue-hover: #0077ed;
  --separator: rgba(0, 0, 0, 0.08);
  --secondary: #6e6e73;
  --text-primary: #1d1d1f;
  --text-regular: #303133;
  --text-muted: #86868b;
  --app-background: #f5f5f7;
  --surface: #ffffff;
  --surface-subtle: #f5f5f7;
  --surface-hover: rgba(0, 0, 0, .035);
  --sidebar-background: rgba(246, 246, 248, .92);
  --input-background: #fbfbfd;
  --input-border: rgba(0, 0, 0, .1);
  --code-background: #17171a;
  --code-text: #d4d4d4;
  --elevated-shadow: 0 8px 30px rgba(0, 0, 0, .055);
  --el-bg-color: var(--surface);
  --el-bg-color-overlay: var(--surface);
  --el-fill-color-blank: var(--surface);
  --el-fill-color-light: var(--surface-subtle);
  --el-fill-color: var(--surface-subtle);
  --el-text-color-primary: var(--text-primary);
  --el-text-color-regular: var(--text-regular);
  --el-text-color-secondary: var(--secondary);
  --el-text-color-placeholder: var(--text-muted);
  --el-border-color: var(--separator);
  --el-border-color-light: var(--separator);
}

:root[data-theme='dark'] {
  color-scheme: dark;
  color: #f5f5f7;
  background: #111318;
  --apple-blue: #0a84ff;
  --apple-blue-hover: #409cff;
  --separator: rgba(255, 255, 255, .1);
  --secondary: #a1a1aa;
  --text-primary: #f5f5f7;
  --text-regular: #e4e4e7;
  --text-muted: #a1a1aa;
  --app-background: #111318;
  --surface: #1a1d23;
  --surface-subtle: #242832;
  --surface-hover: rgba(255, 255, 255, .07);
  --sidebar-background: rgba(24, 27, 33, .92);
  --input-background: #20242c;
  --input-border: rgba(255, 255, 255, .14);
  --code-background: #101216;
  --code-text: #e4e4e7;
  --elevated-shadow: 0 8px 30px rgba(0, 0, 0, .25);
}

button, input, textarea { font: inherit; }

.app-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 100%;
  background: var(--app-background);
}

.app-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 72px;
  padding: 0 24px;
  background: color-mix(in srgb, var(--surface) 80%, transparent);
  border-bottom: 1px solid var(--separator);
  backdrop-filter: saturate(180%) blur(20px);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  z-index: 10;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.app-mark {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  color: #fff;
  background: linear-gradient(145deg, #0a84ff, #0062cc);
  box-shadow: 0 5px 14px rgba(0, 113, 227, .24), inset 0 1px rgba(255,255,255,.35);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: -.3px;
}

.app-title {
  font-size: 17px;
  line-height: 1.2;
  font-weight: 650;
  letter-spacing: -.35px;
  color: var(--text-primary);
}

.subtitle {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--secondary);
}

.header-right { display: flex; align-items: center; gap: 12px; }
.connection-pill {
  display: flex; align-items: center; gap: 7px;
  height: 30px; padding: 0 11px;
  border-radius: 999px; background: rgba(0,113,227,.1);
  color: #0062cc; font-size: 12px; font-weight: 550;
}
.connection-pill.unconfigured { background: rgba(255,149,0,.1); color: #b25000; }
.status-dot, .footer-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.settings-button, .theme-button { border-color: var(--separator) !important; background: color-mix(in srgb, var(--surface) 82%, transparent) !important; }
.settings-button:hover, .theme-button:hover { color: var(--apple-blue) !important; background: var(--surface) !important; }
.theme-option-active { color: var(--apple-blue) !important; font-weight: 650; }

.app-main {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.task-panel {
  width: 292px;
  background: var(--sidebar-background);
  border-right: 1px solid var(--separator);
  overflow-y: auto;
}

.work-area {
  flex: 1;
  overflow-y: auto;
  padding: 28px clamp(20px, 3vw, 44px) 40px;
}

.app-footer {
  min-height: 34px; padding: 0 24px;
  display: flex; align-items: center; gap: 18px;
  background: color-mix(in srgb, var(--surface) 74%, transparent); border-top: 1px solid var(--separator);
  font-size: 11px; color: var(--secondary);
}
.app-footer > span { display: flex; align-items: center; gap: 6px; }
.privacy-note { margin-left: auto; }

.el-button--primary { --el-button-bg-color: var(--apple-blue); --el-button-border-color: var(--apple-blue); --el-button-hover-bg-color: var(--apple-blue-hover); --el-button-hover-border-color: var(--apple-blue-hover); }
.el-button { border-radius: 9px; font-weight: 550; }
.el-dialog { border-radius: 18px !important; box-shadow: 0 24px 80px rgba(0,0,0,.28) !important; }

@media (max-width: 760px) {
  .subtitle, .connection-pill, .app-footer { display: none; }
  .app-header { height: 60px; padding: 0 14px; }
  .app-main { display: block; overflow-y: auto; }
  .task-panel { width: 100%; height: 190px; border-right: 0; border-bottom: 1px solid var(--separator); }
  .work-area { overflow: visible; padding: 18px 12px 30px; }
}
</style>
