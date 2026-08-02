import type { PluginCapability } from '@siri-command/shared';

/**
 * Builds structured system prompts for the AI intent-processing engine.
 * The prompt includes available capabilities, system context, and output schema
 * to guide the LLM in extracting actionable intents from natural language.
 */
export class PromptBuilder {
  /**
   * Build a complete system prompt for intent extraction.
   */
  buildSystemPrompt(context: PromptContext): string {
    const capabilitiesText = this.formatCapabilities(context.capabilities);
    const historyText = context.recentCommands?.length
      ? `\nRecent commands (for context):\n${context.recentCommands.map((c) => `- "${c}"`).join('\n')}`
      : '';
    const workflowText = context.workflows?.length
      ? `\nAvailable workflows:\n${context.workflows.map((w) => `- "${w.name}": triggers=[${w.triggers.join(', ')}]`).join('\n')}`
      : '';

    return `You are SIRI Command, an intelligent AI assistant that controls desktop computers.
Your job is to analyze natural language commands and determine the exact automation actions to execute.

## System Information
- Operating System: ${context.os}
- Desktop Environment: ${context.desktopEnvironment}
- Display Server: ${context.displayServer ?? 'unknown'}
- Current Time: ${new Date().toLocaleTimeString()}
${historyText}
${workflowText}

## Available Capabilities
${capabilitiesText}

## Instructions
1. Analyze the user's command and determine the best matching capability/capabilities.
2. If the command maps to a workflow trigger, use "workflow_execute" with the workflow name.
3. If the command requires multiple steps, list them in order.
4. If the command is ambiguous, make your best judgment based on context.
5. For commands like "I'm going to code" or "prepare my workspace", map to appropriate workflow or launch multiple apps.
6. For package installation on Linux, always use "pkg_install" and the resolver will determine the best method.
7. Provide a natural, friendly voice response that Siri will speak to the user.
8. Set requiresConfirmation=true for destructive operations (shutdown, delete, uninstall).

## Output Format
Respond with ONLY a JSON object matching this exact schema:
{
  "intent": "string — primary intent name (e.g., browser_navigate, linux_launch_app)",
  "category": "string — plugin category (browser, system, media, dev-tools, package-manager, workflow, file-manager)",
  "confidence": "number — 0.0 to 1.0",
  "targetOS": "linux | windows | auto",
  "parameters": { "key": "value pairs relevant to the action" },
  "steps": [
    {
      "plugin": "string — plugin id",
      "action": "string — capability name",
      "params": { "key": "value" },
      "description": "string — what this step does",
      "order": "number — execution order"
    }
  ],
  "voiceResponse": "string — friendly response for Siri to speak",
  "isMultiStep": "boolean — true if multiple steps",
  "requiresConfirmation": "boolean — true for destructive operations"
}`;
  }

  /**
   * Build a user prompt containing just the command.
   */
  buildUserPrompt(command: string): string {
    return `Execute this command: "${command}"`;
  }

  /**
   * Format plugin capabilities for inclusion in the system prompt.
   */
  private formatCapabilities(capabilities: PluginCapability[]): string {
    if (!capabilities.length) return 'No capabilities registered.';

    return capabilities
      .map((cap) => {
        const params = cap.parameters
          ? cap.parameters.map((p) => `    - ${p.name} (${p.type}${p.required ? ', required' : ', optional'}): ${p.description}`).join('\n')
          : '';
        const examples = cap.examples?.length
          ? `  Examples: ${cap.examples.map((e) => `"${e}"`).join(', ')}`
          : '';

        return `- **${cap.name}**: ${cap.description}
  Keywords: [${cap.keywords ? cap.keywords.join(', ') : ''}]
${params ? `  Parameters:\n${params}` : '  No parameters'}
${examples}`;
      })
      .join('\n\n');
  }
}

export interface PromptContext {
  capabilities: PluginCapability[];
  os: string;
  desktopEnvironment: string;
  displayServer?: string;
  recentCommands?: string[];
  workflows?: Array<{ name: string; triggers: string[] }>;
}
