<template>
  <div class="work-area">
    <div class="work-container">
      <el-tabs v-model="workspaceTab" class="workspace-tabs">
        <el-tab-pane name="source">
          <template #label><span class="workspace-tab-label"><span>01</span>分析内容</span></template>
          <div class="input-section">
            <el-form label-position="top" class="input-form">
              <el-form-item label="原始抓包脚本 · 必填" required>
                <el-input
                  v-model="inputForm.rawScript"
                  @input="persistInput"
                  type="textarea"
                  :rows="8"
                  placeholder="粘贴抓包获取的原始请求脚本（$task.fetch 或 $httpClient）..."
                />
              </el-form-item>

              <el-row :gutter="16">
                <el-col :span="12">
                  <el-form-item label="当前账号响应体（非VIP）">
                    <div ref="originalResponseField" class="response-field">
                      <el-input
                        v-model="inputForm.originalResponse"
                        @input="persistInput"
                        type="textarea"
                        :rows="4"
                        placeholder="可选：当前非VIP账号的 API 响应 JSON..."
                      />
                    </div>
                  </el-form-item>
                </el-col>
                <el-col :span="12">
                  <el-form-item label="VIP 会员响应体">
                    <div ref="vipResponseField" class="response-field">
                      <el-input
                        v-model="inputForm.vipResponse"
                        @input="persistInput"
                        type="textarea"
                        :rows="4"
                        placeholder="可选：VIP会员账号的 API 响应 JSON（如果有）..."
                      />
                    </div>
                  </el-form-item>
                </el-col>
              </el-row>
            </el-form>

            <div class="input-actions">
              <el-button @click="clearInput">清空</el-button>
              <el-button type="primary" :loading="isGenerating" @click="handleGenerate">
                <el-icon v-if="!isGenerating"><MagicStick /></el-icon>
                {{ isGenerating ? '生成中...' : '生成脚本' }}
              </el-button>
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane name="output">
          <template #label><span class="workspace-tab-label"><span>02</span>生成结果</span></template>
          <div class="output-section">
            <el-tabs v-model="outputTab" class="output-tabs">
              <el-tab-pane label="脚本代码" name="code">
                <div class="output-content code-area">
                  <div class="code-actions">
                    <el-button size="small" @click="copyCode" :disabled="!scriptCode">
                      <el-icon><CopyDocument /></el-icon>
                      复制
                    </el-button>
                    <el-button size="small" @click="downloadCode" :disabled="!scriptCode">
                      <el-icon><Download /></el-icon>
                      下载
                    </el-button>
                  </div>
                  <pre v-if="scriptCode"><code>{{ scriptCode }}</code></pre>
                  <el-empty v-else description="生成的脚本代码将显示在这里" :image-size="80" />
                </div>
              </el-tab-pane>

              <el-tab-pane label="使用说明" name="guide">
                <div class="output-content guide-area">
                  <div v-if="guideHtml" class="guide-content" v-html="guideHtml"></div>
                  <el-empty v-else description="使用说明将显示在这里" :image-size="80" />
                </div>
              </el-tab-pane>
            </el-tabs>

            <section class="chat-panel" aria-label="调整生成结果">
              <div class="chat-heading">
                <div>
                  <h3>继续调整</h3>
                  <p>在同一模型会话中描述修改要求，模型会保留原始材料与此前输出。</p>
                </div>
              </div>

              <div class="chat-history">
                <div v-if="chatMessages.length === 0 && !isGenerating" class="chat-empty">
                  生成结果后，可在这里继续让模型调整脚本或使用说明。
                </div>
                <article
                  v-for="(message, index) in chatMessages"
                  :key="`${message.role}-${index}`"
                  :class="['chat-message', message.role]"
                >
                  <span class="chat-message-role">{{ message.role === 'user' ? '你' : '模型' }}</span>
                  <div class="chat-message-content" v-html="renderMarkdown(message.content)"></div>
                </article>
                <article v-if="isGenerating && (chatMessages.length > 0 || chatReply)" class="chat-message assistant">
                  <span class="chat-message-role">模型</span>
                  <div v-if="chatReply" class="chat-message-content" v-html="renderMarkdown(chatReply)"></div>
                  <div v-else class="chat-typing">正在生成调整结果…</div>
                </article>
              </div>

              <div class="chat-composer">
                <el-input
                  v-model="chatInput"
                  type="textarea"
                  :autosize="{ minRows: 2, maxRows: 4 }"
                  :disabled="!task || isGenerating"
                  placeholder="例如：保留现有结构，只调整错误处理逻辑…"
                  aria-label="输入调整要求"
                  @keydown.enter.exact.prevent="sendChat"
                />
                <el-button v-if="isGenerating" type="warning" plain @click="$emit('stop')">
                  停止
                </el-button>
                <el-button v-else type="primary" :disabled="!task || !chatInput.trim()" @click="sendChat">
                  发送
                </el-button>
              </div>
            </section>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, computed, onMounted, onBeforeUnmount } from 'vue'
import { MagicStick, CopyDocument, Download } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import MarkdownIt from 'markdown-it'

// 原始 HTML 会被转义，避免将模型返回的内容直接作为页面 HTML 执行。
const markdown = new MarkdownIt({ html: false, linkify: true })

const props = defineProps({
  task: {
    type: Object,
    default: null
  },
  isGenerating: {
    type: Boolean,
    default: false
  },
  output: {
    type: String,
    default: ''
  },
  chatReply: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['generate', 'chat', 'stop', 'update-input'])

// 输入表单
const inputForm = ref({
  rawScript: '',
  originalResponse: '',
  vipResponse: ''
})

// 输出标签页
const outputTab = ref('code')
const workspaceTab = ref('source')
const chatInput = ref('')
const originalResponseField = ref(null)
const vipResponseField = ref(null)
let responseSizeObserver
let originalResponseTextarea
let vipResponseTextarea

// 从输出中分离代码和使用说明
const scriptCode = computed(() => {
  if (!props.output) return ''
  // 尝试提取 ```javascript ... ``` 块
  const codeMatch = props.output.match(/```javascript\n([\s\S]*?)```/)
  if (codeMatch) return codeMatch[1]
  // 如果没有代码块标记，返回整个输出
  return props.output
})

const guideText = computed(() => {
  if (!props.output) return ''
  // 移除代码块后的内容作为使用说明
  let text = props.output
  // 移除 ```javascript ... ``` 块
  text = text.replace(/```javascript\n[\s\S]*?```/g, '')
  // 移除 ``` 块
  text = text.replace(/```[\s\S]*?```/g, '')
  // 清理多余的空行
  text = text.replace(/\n{3,}/g, '\n\n').trim()
  return text || ''
})

const guideHtml = computed(() => markdown.render(guideText.value))
const chatMessages = computed(() => props.task?.chat_history || [])

function renderMarkdown(content) {
  return markdown.render(content || '')
}

function syncResponseScroll(source, target) {
  if (target.scrollTop !== source.scrollTop) target.scrollTop = source.scrollTop
  if (target.scrollLeft !== source.scrollLeft) target.scrollLeft = source.scrollLeft
}

function syncResponseHeight(source, target) {
  const sourceHeight = source.offsetHeight
  if (target.offsetHeight !== sourceHeight) target.style.height = `${sourceHeight}px`
}

function setupResponseComparison() {
  originalResponseTextarea = originalResponseField.value?.querySelector('textarea')
  vipResponseTextarea = vipResponseField.value?.querySelector('textarea')
  if (!originalResponseTextarea || !vipResponseTextarea) return

  originalResponseTextarea.addEventListener('scroll', () => syncResponseScroll(originalResponseTextarea, vipResponseTextarea))
  vipResponseTextarea.addEventListener('scroll', () => syncResponseScroll(vipResponseTextarea, originalResponseTextarea))

  if (typeof ResizeObserver === 'undefined') return

  responseSizeObserver = new ResizeObserver((entries) => {
    entries.forEach(({ target }) => {
      const pairedTextarea = target === originalResponseTextarea ? vipResponseTextarea : originalResponseTextarea
      syncResponseHeight(target, pairedTextarea)
    })
  })
  responseSizeObserver.observe(originalResponseTextarea)
  responseSizeObserver.observe(vipResponseTextarea)
}

onMounted(setupResponseComparison)

onBeforeUnmount(() => {
  responseSizeObserver?.disconnect()
})

// Watch for task changes
watch(() => props.task, (newTask) => {
  chatInput.value = ''
  inputForm.value = {
    rawScript: '',
    originalResponse: '',
    vipResponse: ''
  }

  if (newTask?.input_data) {
    try {
      const data = JSON.parse(newTask.input_data)
      inputForm.value = {
        rawScript: data.rawScript || '',
        originalResponse: data.originalResponse || '',
        vipResponse: data.vipResponse || ''
      }
    } catch (e) {
      inputForm.value.rawScript = newTask.input_data || ''
    }
  }
}, { immediate: true })

function clearInput() {
  inputForm.value = {
    rawScript: '',
    originalResponse: '',
    vipResponse: ''
  }
  persistInput()
}

function persistInput() {
  emit('update-input', JSON.stringify(inputForm.value))
}

function handleGenerate() {
  if (!inputForm.value.rawScript.trim()) {
    ElMessage.warning('请输入原始抓包脚本')
    return
  }
  // 生成前再次持久化当前输入，确保任务记录与请求内容一致
  const inputData = JSON.stringify(inputForm.value)
  emit('update-input', inputData)
  outputTab.value = 'code'
  workspaceTab.value = 'output'
  emit('generate', inputData)
}

function sendChat() {
  const message = chatInput.value.trim()
  if (!message || props.isGenerating || !props.task) return
  chatInput.value = ''
  emit('chat', message)
}

async function copyCode() {
  try {
    await navigator.clipboard.writeText(scriptCode.value)
    ElMessage.success('代码已复制到剪贴板')
  } catch (err) {
    ElMessage.error('复制失败')
  }
}

function downloadCode() {
  const blob = new Blob([scriptCode.value], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `qx-vip-unlock-${Date.now()}.js`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  ElMessage.success('下载成功')
}
</script>

<style scoped>
.work-area {
  height: 100%;
}

.work-container {
  max-width: 1180px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.workspace-tabs { width: 100%; }
.workspace-tabs :deep(.el-tabs__header) { margin: 0 0 20px; }
.workspace-tabs :deep(.el-tabs__nav-wrap::after) { background: var(--separator); }
.workspace-tabs :deep(.el-tabs__active-bar) { height: 2px; background: #0071e3; }
.workspace-tabs :deep(.el-tabs__item) { height: 42px; color: var(--secondary); }
.workspace-tabs :deep(.el-tabs__item.is-active) { color: var(--text-primary); }
.workspace-tab-label { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 650; }
.workspace-tab-label > span { color: #0071e3; font-size: 11px; letter-spacing: .6px; }

.input-section {
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: 16px; padding: 24px;
  box-shadow: var(--elevated-shadow);
}

.input-form {
  margin-top: 0;
}
.response-field { width: 100%; }

.input-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 18px; padding-top:18px; border-top:1px solid var(--separator);
}

.output-section {
  position: relative;
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: 16px; padding: 24px;
  box-shadow: var(--elevated-shadow);
  flex: 1;
  min-height: 400px;
  display: flex;
  flex-direction: column;
}

.output-tabs {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.output-tabs :deep(.el-tabs__content) {
  flex: 1;
  overflow: hidden;
}

.output-tabs :deep(.el-tab-pane) {
  height: 100%;
}

.output-content {
  background: var(--surface-subtle);
  border-radius: 12px;
  padding: 16px;
  overflow: auto;
  min-height: 250px;
  max-height: 500px;
}

.code-area {
  position: relative;
  background: var(--code-background);
  padding: 0;
}

.code-actions { position: absolute; top: 12px; right: 12px; z-index: 1; display: flex; gap: 8px; }
.code-area pre {
  margin: 0;
  padding: 16px;
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  overflow-x: auto;
}

.code-area code {
  color: var(--code-text);
}

.guide-area {
  background: var(--surface);
}

.guide-content {
  font-size: 14px;
  line-height: 1.8;
  color: var(--text-regular);
}

.guide-content :deep(h1),
.guide-content :deep(h2),
.guide-content :deep(h3) {
  font-size: 18px;
  font-weight: 600;
  margin: 20px 0 8px;
  color: var(--text-regular);
}

.guide-content :deep(h1):first-child,
.guide-content :deep(h2):first-child,
.guide-content :deep(h3):first-child { margin-top: 0; }

.guide-content :deep(h4) {
  font-size: 14px;
  font-weight: 600;
  margin: 12px 0 6px;
  color: var(--secondary);
}

.guide-content :deep(ul),
.guide-content :deep(ol) {
  padding-left: 20px;
  margin: 8px 0;
}

.guide-content :deep(li) {
  margin: 4px 0;
}

.guide-content :deep(p) { margin: 8px 0; }
.guide-content :deep(strong) { color: var(--text-primary); font-weight: 650; }
.guide-content :deep(a) { color: #0071e3; text-decoration: none; }
.guide-content :deep(a:hover) { text-decoration: underline; }
.guide-content :deep(blockquote) {
  margin: 12px 0;
  padding: 8px 12px;
  color: var(--secondary);
  background: var(--surface-subtle);
  border-left: 3px solid #0071e3;
}

.guide-content :deep(code) {
  background: var(--surface-subtle);
  padding: 2px 6px;
  border-radius: 4px;
  font-family: 'Monaco', 'Menlo', monospace;
  font-size: 12px;
}

.guide-content :deep(pre) {
  background: var(--surface-subtle);
  padding: 12px;
  border-radius: 6px;
  overflow-x: auto;
}

.guide-content :deep(pre code) { padding: 0; background: transparent; }

.chat-panel {
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid var(--separator);
}

.chat-heading h3 { margin: 0; color: var(--text-primary); font-size: 15px; font-weight: 650; }
.chat-heading p { margin: 4px 0 12px; color: var(--secondary); font-size: 12px; }
.chat-history {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 280px;
  padding: 2px 2px 2px 0;
  overflow-y: auto;
}
.chat-empty {
  padding: 16px;
  color: var(--text-muted);
  font-size: 13px;
  text-align: center;
  background: var(--surface-subtle);
  border-radius: 10px;
}
.chat-message {
  max-width: 88%;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--surface-subtle);
}
.chat-message.user { align-self: flex-end; color: #fff; background: #0071e3; }
.chat-message.assistant { align-self: flex-start; border: 1px solid var(--separator); background: var(--surface); }
.chat-message-role { display: block; margin-bottom: 3px; font-size: 11px; font-weight: 650; opacity: .72; }
.chat-message-content { font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
.chat-message-content :deep(p) { margin: 0 0 7px; }
.chat-message-content :deep(p:last-child) { margin-bottom: 0; }
.chat-message-content :deep(ul),
.chat-message-content :deep(ol) { margin: 6px 0; padding-left: 18px; }
.chat-message-content :deep(pre) { margin: 7px 0 0; padding: 9px; overflow-x: auto; border-radius: 6px; background: rgba(0, 0, 0, .08); }
.chat-message-content :deep(code) { font-family: 'Monaco', 'Menlo', monospace; font-size: 12px; }
.chat-message.user .chat-message-content :deep(a) { color: #fff; text-decoration: underline; }
.chat-typing { color: var(--text-muted); font-size: 13px; }
.chat-composer { display: flex; align-items: flex-end; gap: 10px; margin-top: 12px; }
.chat-composer :deep(.el-textarea__inner) { resize: none; }
.chat-composer .el-button { flex: 0 0 auto; }

:deep(.el-textarea__inner) {
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  font-size: 13px;
  line-height: 1.6;
  resize: vertical;
}
:deep(.el-textarea__inner), :deep(.el-input__wrapper) { border-radius:10px; box-shadow:0 0 0 1px var(--input-border) inset; background:var(--input-background); }
:deep(.el-textarea__inner:focus), :deep(.el-input__wrapper.is-focus) { box-shadow:0 0 0 2px rgba(0,113,227,.55) inset; }
:deep(.el-tabs__item) { color:var(--secondary); font-weight:550; }
:deep(.el-tabs__item.is-active) { color:var(--text-primary); }
:deep(.el-tabs__active-bar) { background:var(--text-primary); }

:deep(.el-form-item__label) {
  font-weight: 500;
}

@media (max-width: 760px) {
  .input-section, .output-section { padding:18px 14px; border-radius:14px; }
  :deep(.el-row) { display:block; }
  :deep(.el-col-12) { max-width:100%; flex:0 0 100%; }
  .chat-message { max-width: 96%; }
}
</style>
