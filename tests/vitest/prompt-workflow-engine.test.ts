import { describe, expect, it } from 'vitest'
import {
  applyPromptWorkflows,
  hasPromptTextToken
} from '@renderer/features/prompt-editor/promptWorkflowEngine'

describe('workflow engine', () => {
  it('replaces every prompt text token', () => {
    expect(
      applyPromptWorkflows('Prompt', [
        'First [[PROMPT_TEXT]] between [[PROMPT_TEXT]] last'
      ])
    ).toBe('First Prompt between Prompt last')
  })

  it('applies selected workflows in order', () => {
    expect(
      applyPromptWorkflows('Prompt', [
        'Inner [[PROMPT_TEXT]] wrapper',
        'Workflow prefix\n\n[[PROMPT_TEXT]]\n\nWorkflow suffix'
      ])
    ).toBe('Workflow prefix\n\nInner Prompt wrapper\n\nWorkflow suffix')
  })

  it('ignores workflows without the prompt text token', () => {
    expect(applyPromptWorkflows('Prompt', ['No insertion point'])).toBe('Prompt')
    expect(hasPromptTextToken('[[prompt_text]]')).toBe(false)
  })
})
