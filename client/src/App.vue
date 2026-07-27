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
import { ref, computed, onMounted } from 'vue'
import { Setting } from '@element-plus/icons-vue'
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

// Computed
const activeTask = computed(() => {
  if (!activeTaskId.value) return null
  return tasks.value.find(t => t.id === activeTaskId.value) || null
})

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

  try {
    await generateScript(inputData, activeTaskId.value, (chunk) => {
      output.value += chunk
    }, (taskId) => {
      // Update task with new output
      const index = tasks.value.findIndex(t => t.id === taskId)
      if (index !== -1) {
        tasks.value[index].output_script = output.value
        tasks.value[index].status = 'completed'
      }
      isGenerating.value = false
    })
  } catch (err) {
    output.value = `错误: ${err.message}`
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
      isGenerating.value = false
    })
  } catch (err) {
    if (activeTaskId.value === taskId) {
      output.value = `错误: ${err.message}`
    }
    chatReply.value = ''
    isGenerating.value = false
  }
}

// Initialize
onMounted(async () => {
  initStorage() // 初始化本地存储
  await loadConfigs()
  await loadTemplates()
  await loadTasks()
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

:root {
  color: #1d1d1f;
  background: #f5f5f7;
  font-synthesis: none;
  --apple-blue: #0071e3;
  --apple-blue-hover: #0077ed;
  --separator: rgba(0, 0, 0, 0.08);
  --secondary: #6e6e73;
}

button, input, textarea { font: inherit; }

.app-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 100%;
  background: #f5f5f7;
}

.app-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 72px;
  padding: 0 24px;
  background: rgba(255, 255, 255, 0.78);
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
.settings-button { border-color: var(--separator) !important; background: rgba(255,255,255,.65) !important; }
.settings-button:hover { color: var(--apple-blue) !important; background: #fff !important; }

.app-main {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.task-panel {
  width: 292px;
  background: rgba(246, 246, 248, .92);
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
  background: rgba(255,255,255,.72); border-top: 1px solid var(--separator);
  font-size: 11px; color: var(--secondary);
}
.app-footer > span { display: flex; align-items: center; gap: 6px; }
.privacy-note { margin-left: auto; }

.el-button--primary { --el-button-bg-color: var(--apple-blue); --el-button-border-color: var(--apple-blue); --el-button-hover-bg-color: var(--apple-blue-hover); --el-button-hover-border-color: var(--apple-blue-hover); }
.el-button { border-radius: 9px; font-weight: 550; }
.el-dialog { border-radius: 18px !important; box-shadow: 0 24px 80px rgba(0,0,0,.18) !important; }

@media (max-width: 760px) {
  .subtitle, .connection-pill, .app-footer { display: none; }
  .app-header { height: 60px; padding: 0 14px; }
  .app-main { display: block; overflow-y: auto; }
  .task-panel { width: 100%; height: 190px; border-right: 0; border-bottom: 1px solid var(--separator); }
  .work-area { overflow: visible; padding: 18px 12px 30px; }
}
</style>
