/**
 * 生成脚本相关函数 - 前端直接调用 LLM
 */
import * as storage from '../utils/storage'
import * as llm from '../utils/llm'

/**
 * 生成脚本（流式输出）
 * @param {string} inputData - JSON 字符串 { rawScript, originalResponse, vipResponse }
 * @param {number|string|null} taskId - 当前项目 ID；未提供时才创建项目
 * @param {function} onChunk - 每个块的回调
 * @param {function} onComplete - 完成或中断时的回调，接收 task
 * @param {AbortSignal} signal - 用于中断流式请求的信号
 */
export async function generateScript(inputData, taskId, onChunk, onComplete, signal) {
  // 解析输入数据
  let userInput
  try {
    userInput = JSON.parse(inputData)
  } catch (e) {
    // 如果不是 JSON，当作 rawScript
    userInput = { rawScript: inputData, originalResponse: '', vipResponse: '' }
  }

  // 获取配置和模板
  const config = storage.getActiveConfig()
  const template = storage.getActiveTemplate()

  if (!config) {
    throw new Error('请先在设置中配置 API')
  }

  if (!template) {
    throw new Error('未找到提示词模板')
  }

  // 优先覆盖当前项目；只有没有当前项目时才创建新项目。
  const existingTask = taskId !== null && taskId !== undefined ? storage.getTask(taskId) : null
  const task = storage.saveTask({
    ...(existingTask || { name: `任务 ${new Date().toLocaleString()}` }),
    input_data: inputData,
    api_config_id: config.id,
    prompt_template_id: template.id,
    status: 'streaming',
    output_script: '',
    error_message: ''
  })

  let fullOutput = ''
  const conversationMessages = llm.buildConversationMessages(template, userInput)

  try {
    // 流式调用 LLM
    await llm.callLLMStreamWithMessages(config, conversationMessages, (chunk) => {
      fullOutput += chunk
      onChunk(chunk)
    }, signal)

    // 更新任务为完成
    const completedTask = storage.saveTask({
      ...task,
      output_script: fullOutput,
      status: 'completed',
      conversation_messages: [...conversationMessages, { role: 'assistant', content: fullOutput }],
      chat_history: []
    })

    onComplete(completedTask)
  } catch (err) {
    const interrupted = err.name === 'AbortError'
    const partialMessage = fullOutput ? [{ role: 'assistant', content: fullOutput }] : []
    const updatedTask = storage.saveTask({
      ...task,
      output_script: fullOutput,
      status: interrupted ? 'interrupted' : 'failed',
      error_message: interrupted ? '已停止生成' : err.message,
      conversation_messages: [...conversationMessages, ...partialMessage],
      chat_history: []
    })
    if (interrupted) onComplete(updatedTask)
    throw err
  }
}

function parseInputData(inputData) {
  try {
    return JSON.parse(inputData)
  } catch (e) {
    return { rawScript: inputData, originalResponse: '', vipResponse: '' }
  }
}

function getConversationMessages(task) {
  if (Array.isArray(task.conversation_messages) && task.conversation_messages.length > 0) {
    return task.conversation_messages
  }

  const template = storage.getPromptTemplates().find(item => item.id === task.prompt_template_id) || storage.getActiveTemplate()
  if (!template) throw new Error('未找到生成此项目所需的提示词模板')

  const messages = llm.buildConversationMessages(template, parseInputData(task.input_data || ''))
  if (task.output_script) messages.push({ role: 'assistant', content: task.output_script })
  return messages
}

/**
 * 在当前项目的模型会话中继续调整结果。
 */
export async function continueConversation(taskId, userMessage, onStart, onChunk, onComplete, signal) {
  const task = storage.getTask(taskId)
  if (!task) throw new Error('当前项目不存在')

  const config = storage.getApiConfigs().find(item => item.id === task.api_config_id) || storage.getActiveConfig()
  if (!config) throw new Error('请先在设置中配置 API')

  const conversationMessages = getConversationMessages(task)
  const nextUserMessage = { role: 'user', content: userMessage }
  const chatHistory = Array.isArray(task.chat_history) ? task.chat_history : []
  const streamingTask = storage.saveTask({
    ...task,
    conversation_messages: [...conversationMessages, nextUserMessage],
    chat_history: [...chatHistory, nextUserMessage],
    status: 'streaming',
    error_message: ''
  })
  onStart(streamingTask)

  let fullOutput = ''
  try {
    await llm.callLLMStreamWithMessages(config, streamingTask.conversation_messages, (chunk) => {
      fullOutput += chunk
      onChunk(chunk)
    }, signal)

    const assistantMessage = { role: 'assistant', content: fullOutput }
    const completedTask = storage.saveTask({
      ...streamingTask,
      conversation_messages: [...streamingTask.conversation_messages, assistantMessage],
      chat_history: [...streamingTask.chat_history, assistantMessage],
      output_script: fullOutput,
      status: 'completed'
    })
    onComplete(completedTask)
  } catch (err) {
    const interrupted = err.name === 'AbortError'
    const partialMessage = fullOutput ? [{ role: 'assistant', content: fullOutput }] : []
    const updatedTask = storage.saveTask({
      ...streamingTask,
      conversation_messages: [...streamingTask.conversation_messages, ...partialMessage],
      chat_history: [...streamingTask.chat_history, ...partialMessage],
      output_script: fullOutput,
      status: interrupted ? 'interrupted' : 'failed',
      error_message: interrupted ? '已停止生成' : err.message
    })
    if (interrupted) onComplete(updatedTask)
    throw err
  }
}
