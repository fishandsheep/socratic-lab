import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  getVoiceStatus,
  normalizeVoiceAudioMeta,
  resolveVoiceSttConfig,
  transcribeAudioBuffer,
} from '../voice.js';
import { LearningStore } from '../db.js';
import { AuthManager } from '../auth.js';
import { AgentOrchestrator } from '../agents/registry.js';
import { LabDistroManager } from '../lab.js';
import { createApp } from '../app.js';
import {
  extractSpeechRecognitionTranscript,
  formatRecordingDuration,
  joinTranscriptParts,
  mapSpeechError,
  resolveVoiceEngine,
} from '../../web/utils/voiceInput.js';
import { ComposerBar } from '../../web/components/ComposerBar.js';
import { TutorPane } from '../../web/components/TutorPane.js';
import type { AgentDescriptor, MessageRecord } from '../../shared/types.js';

const MOCK_AGENTS: AgentDescriptor[] = [
  {
    id: 'antigravity',
    name: 'Antigravity',
    protocol: 'acp',
    command: 'agy',
    installed: true,
    verifiedOnHost: true,
    status: 'available',
    models: [
      {
        id: 'gemini-3-pro',
        name: 'Gemini 3 Pro',
        providerId: 'google',
        providerName: 'Google',
        displayName: 'Gemini 3 Pro',
      },
    ],
    defaultModelId: 'gemini-3-pro',
    effortOptions: [
      { id: 'low', name: 'Low' },
      { id: 'high', name: 'High' },
    ],
    defaultEffort: 'high',
  },
];

describe('Free cloud STT server config & routes', () => {
  it('resolves cloud STT provider priority (custom > siliconflow > groq > none)', () => {
    assert.equal(resolveVoiceSttConfig({}).configured, false);
    assert.equal(getVoiceStatus({}).cloudConfigured, false);

    const groq = resolveVoiceSttConfig({ GROQ_API_KEY: 'gsk-test' });
    assert.equal(groq.configured, true);
    assert.equal(groq.provider, 'groq');
    assert.equal(groq.model, 'whisper-large-v3-turbo');

    const sf = resolveVoiceSttConfig({
      SILICONFLOW_API_KEY: 'sf-test',
      GROQ_API_KEY: 'gsk-test',
    });
    assert.equal(sf.provider, 'siliconflow');
    assert.equal(sf.model, 'FunAudioLLM/SenseVoiceSmall');

    const custom = resolveVoiceSttConfig({
      VOICE_STT_API_URL: 'https://example.test/v1/audio/transcriptions',
      VOICE_STT_API_KEY: 'custom-key',
      VOICE_STT_MODEL: 'my-whisper',
      SILICONFLOW_API_KEY: 'sf-test',
    });
    assert.equal(custom.provider, 'custom');
    assert.equal(custom.model, 'my-whisper');
  });

  it('normalizes codec-suffixed audio MIME types cleanly', () => {
    assert.deepEqual(normalizeVoiceAudioMeta('audio/webm;codecs=opus', 'blob'), {
      cleanMime: 'audio/webm',
      fileName: 'recording.webm',
    });
    assert.deepEqual(normalizeVoiceAudioMeta('audio/mp4;codecs=mp4a.40.2'), {
      cleanMime: 'audio/mp4',
      fileName: 'recording.m4a',
    });
  });

  it('forwards multipart audio to configured free cloud STT API via /api/voice/transcribe', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'socratic-voice-test-'));
    try {
      const store = new LearningStore(join(dir, 'test.db'));
      const auth = new AuthManager({
        token: 'test-token-1234567890',
        tokenSource: 'env',
        requireAuthLocal: false,
      });
      const orchestrator = new AgentOrchestrator(store, dir, []);
      const labDistros = new LabDistroManager(dir);

      let capturedUrl = '';
      let capturedAuth = '';
      let capturedModel = '';
      let capturedLang = '';

      const mockFetch: typeof fetch = async (input, init) => {
        capturedUrl = String(input);
        const headers = new Headers(init?.headers);
        capturedAuth = headers.get('authorization') ?? '';
        const form = init?.body as FormData;
        capturedModel = String(form.get('model') ?? '');
        capturedLang = String(form.get('language') ?? '');
        return new Response(JSON.stringify({ text: 'TCP 三次握手为什么不是两次？' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const app = createApp({
        store,
        auth,
        orchestrator,
        labDistros,
        voiceEnv: { SILICONFLOW_API_KEY: 'sk-free-sf-key' },
        voiceFetch: mockFetch,
      });

      const statusRes = await app.fetch(new Request('http://localhost/api/voice/status'));
      assert.equal(statusRes.status, 200);
      const statusBody = (await statusRes.json()) as {
        cloudConfigured: boolean;
        provider: string;
        model: string;
      };
      assert.equal(statusBody.cloudConfigured, true);
      assert.equal(statusBody.provider, 'siliconflow');
      assert.equal(statusBody.model, 'FunAudioLLM/SenseVoiceSmall');

      const uploadForm = new FormData();
      uploadForm.append(
        'audio',
        new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: 'audio/webm;codecs=opus' }),
        'recording.webm',
      );
      uploadForm.append('language', 'zh');

      const txRes = await app.fetch(
        new Request('http://localhost/api/voice/transcribe', {
          method: 'POST',
          body: uploadForm,
        }),
      );
      assert.equal(txRes.status, 200);
      const txBody = (await txRes.json()) as { text: string; provider: string; model: string };
      assert.equal(txBody.text, 'TCP 三次握手为什么不是两次？');
      assert.equal(txBody.provider, 'siliconflow');
      assert.equal(capturedUrl, 'https://api.siliconflow.cn/v1/audio/transcriptions');
      assert.equal(capturedAuth, 'Bearer sk-free-sf-key');
      assert.equal(capturedModel, 'FunAudioLLM/SenseVoiceSmall');
      assert.equal(capturedLang, 'zh');

      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects empty audio buffers cleanly in transcribeAudioBuffer', async () => {
    const cfg = resolveVoiceSttConfig({ GROQ_API_KEY: 'gsk-test' });
    await assert.rejects(
      () => transcribeAudioBuffer({ buffer: new Uint8Array(), config: cfg }),
      /empty/i,
    );
  });

  it('persists UI cloud voice config via PUT/DELETE /api/voice/config without leaking apiKey', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'socratic-voice-cfg-'));
    try {
      const store = new LearningStore(join(dir, 'test.db'));
      const auth = new AuthManager({
        token: 'test-token-1234567890',
        tokenSource: 'env',
        requireAuthLocal: false,
      });
      const orchestrator = new AgentOrchestrator(store, dir, []);
      const labDistros = new LabDistroManager(dir);

      const app = createApp({
        store,
        auth,
        orchestrator,
        labDistros,
        voiceEnv: {},
      });

      const saveRes = await app.fetch(
        new Request('http://localhost/api/voice/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'groq',
            apiKey: 'gsk-secret-key-999',
          }),
        }),
      );
      assert.equal(saveRes.status, 200);
      const savedText = await saveRes.text();
      assert.ok(!savedText.includes('gsk-secret-key-999'));
      const saved = JSON.parse(savedText) as {
        cloudConfigured: boolean;
        provider: string;
        model: string;
        source: string;
      };
      assert.equal(saved.cloudConfigured, true);
      assert.equal(saved.provider, 'groq');
      assert.equal(saved.model, 'whisper-large-v3-turbo');
      assert.equal(saved.source, 'ui');

      const badRes = await app.fetch(
        new Request('http://localhost/api/voice/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'custom',
            apiKey: 'key',
            apiUrl: 'ftp://invalid.example',
          }),
        }),
      );
      assert.equal(badRes.status, 400);

      const delRes = await app.fetch(
        new Request('http://localhost/api/voice/config', { method: 'DELETE' }),
      );
      assert.equal(delRes.status, 200);
      const afterDel = (await delRes.json()) as { cloudConfigured: boolean; source: string | null };
      assert.equal(afterDel.cloudConfigured, false);
      assert.equal(afterDel.source, null);

      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Voice input transcript helpers', () => {
  it('joins CJK and English transcript segments naturally and deduplicates Android final repeats', () => {
    assert.equal(joinTranscriptParts('我想理解', 'TCP握手'), '我想理解TCP握手');
    assert.equal(joinTranscriptParts('hello', 'world'), 'hello world');
    assert.equal(formatRecordingDuration(65), '01:05');

    const extracted = extractSpeechRecognitionTranscript([
      { isFinal: true, length: 1, 0: { transcript: '什么是' } },
      { isFinal: true, length: 1, 0: { transcript: '什么是' } },
      { isFinal: true, length: 1, 0: { transcript: '虚拟内存' } },
      { isFinal: false, length: 1, 0: { transcript: '分页机制' } },
    ]);
    assert.equal(extracted.finalText, '什么是虚拟内存');
    assert.equal(extracted.interimText, '分页机制');
    assert.equal(extracted.combined, '什么是虚拟内存分页机制');

    assert.equal(
      resolveVoiceEngine(
        { isSecureContext: true, hasWebSpeech: true, hasMediaRecorder: true },
        { cloudConfigured: true, provider: 'groq', providerLabel: 'Groq Whisper', model: 'whisper-large-v3-turbo' },
      ),
      'cloud',
    );
    assert.equal(
      resolveVoiceEngine(
        { isSecureContext: true, hasWebSpeech: true, hasMediaRecorder: true },
        { cloudConfigured: false, provider: null, providerLabel: null, model: null },
      ),
      'browser-cloud',
    );

    const iosErr = mapSpeechError('service-not-allowed', 'zh', {
      isIos: true,
      isIosStandalone: false,
      isIosNonSafari: false,
      isAndroid: false,
    });
    assert.equal(iosErr.suggestCloudSetup, true);
    assert.ok(iosErr.message.includes('service-not-allowed'));
    assert.ok(iosErr.message.includes('启用听写'));

    const androidErr = mapSpeechError('not-allowed', 'zh', {
      isIos: false,
      isIosStandalone: false,
      isIosNonSafari: false,
      isAndroid: true,
    });
    assert.equal(androidErr.suggestCloudSetup, true);
    assert.ok(androidErr.message.includes('Google'));
  });
});

describe('Mobile voice-first composer & tutor thinking UI', () => {
  it('defaults ComposerBar to voice mode without <textarea> on mobile, and keeps <textarea> on desktop', () => {
    const baseProps = {
      locale: 'zh' as const,
      hasMessages: false,
      draftInput: '',
      isBusy: false,
      reducedMotion: true,
      activeAgentId: 'antigravity' as const,
      activeModelId: 'gemini-3-pro',
      activeReasoningEffort: 'high',
      activeThinkingEnabled: true,
      agents: MOCK_AGENTS,
      availableModels: MOCK_AGENTS[0].models,
      availableEfforts: MOCK_AGENTS[0].effortOptions,
      probingModels: false,
      onRefreshModels: () => {},
      agentLiveStatus: 'available' as const,
      agentStatusDetail: null,
      autoAttachTerminal: false,
      terminalLineCount: 0,
      onDraftInputChange: () => {},
      onChangeAgent: () => {},
      onChangeModel: () => {},
      onChangeReasoningEffort: () => {},
      onToggleThinking: () => {},
      onToggleAutoAttachTerminal: () => {},
      onSendMessage: () => {},
      onCancelTurn: () => {},
      isMobileKeyboardOpen: false,
      voiceStatus: {
        cloudConfigured: false,
        provider: null,
        providerLabel: null,
        model: null,
      },
    };

    const mobileHtml = renderToStaticMarkup(
      React.createElement(ComposerBar, { ...baseProps, isTouchMobile: true }),
    );
    assert.ok(mobileHtml.includes('data-input-mode="voice"'));
    assert.ok(!mobileHtml.includes('<textarea'));
    assert.ok(mobileHtml.includes('点击说话'));
    assert.ok(mobileHtml.includes('切换键盘输入'));

    const desktopHtml = renderToStaticMarkup(
      React.createElement(ComposerBar, { ...baseProps, isTouchMobile: false }),
    );
    assert.ok(desktopHtml.includes('data-input-mode="text"'));
    assert.ok(desktopHtml.includes('<textarea'));
    assert.match(desktopHtml, /aria-label="发送"/);

    const busyHtml = renderToStaticMarkup(
      React.createElement(ComposerBar, {
        ...baseProps,
        isTouchMobile: false,
        isBusy: true,
        draftInput: '下一条问题',
      }),
    );
    assert.match(busyHtml, /<textarea[^>]*>下一条问题<\/textarea>/);
    assert.match(busyHtml, /aria-label="停止"/);
    assert.doesNotMatch(busyHtml, /aria-label="发送"/);
  });

  it('hides thinking trace and brain indicator while tutor is thinking, and keeps settled trace collapsed without brain icon', () => {
    const settledMsg: MessageRecord = {
      id: 'm-1',
      sessionId: 's-1',
      role: 'assistant',
      content: '先想一想：如果只有两次握手会发生什么？',
      thinking: 'SETTLED_INTERNAL_REASONING_TEXT',
      createdAt: Date.now(),
    };

    const html = renderToStaticMarkup(
      React.createElement(TutorPane, {
        pendingTutor: 'auto', switchingTutor: false, onChooseTutor: () => {},
        locale: 'zh',
        onToggleLocale: () => {},
        theme: 'dark',
        onToggleTheme: () => {},
        session: null,
        activeAgentId: 'antigravity',
        activeModelId: 'gemini-3-pro',
        activeReasoningEffort: 'high',
        activeThinkingEnabled: true,
        activeLearningDepth: 'medium',
        confirmingDepth: false,
        aiTopics: null,
        refreshingTopics: false,
        topicFocusDomain: '',
        messages: [settledMsg],
        streaming: {
          messageId: 'm-2',
          content: '',
          thinking: 'STREAMING_INTERNAL_REASONING_TEXT',
          toolCalls: [],
          usage: null,
          isDone: false,
        },
        pendingApprovals: [],
        agents: MOCK_AGENTS,
        availableModels: MOCK_AGENTS[0].models,
        availableEfforts: MOCK_AGENTS[0].effortOptions,
        probingModels: false,
        onRefreshModels: () => {},
        agentLiveStatus: 'busy',
        agentStatusDetail: null,
        labSetupNotice: null,
        errorBanner: null,
        draftInput: '',
        attachedTerminalOutput: null,
        autoAttachTerminal: false,
        terminalLineCount: 0,
        lastRunCommand: null,
        liveAnnouncement: '',
        onDraftInputChange: () => {},
        onClearAttachedTerminal: () => {},
        onToggleAutoAttachTerminal: () => {},
        onChangeAgent: () => {},
        onChangeModel: () => {},
        onChangeReasoningEffort: () => {},
        onToggleThinking: () => {},
        onOpenProfileModal: () => {},
        onTopicFocusDomainChange: () => {},
        onRefreshTopics: () => {},
        onResetTopics: () => {},
        onSelectDepth: () => {},
        onStartConceptSession: () => {},
        onSendMessage: () => {},
        onEditMessage: async () => {},
        onRetryLastTurn: () => {},
        onStreamingSettled: () => {},
        onPickStarterTopic: () => {},
        onSendLastRunOutput: () => {},
        onDismissLastRun: () => {},
        onDiagnoseLabSetup: () => {},
        onDismissLabSetupNotice: () => {},
        onCancelTurn: () => {},
        onResolveApproval: async () => {},
        onRunInTerminal: () => {},
        onAskTutorFromVisual: () => {},
        onQuickVisualize: () => {},
        onExportNotes: () => {},
        onDismissError: () => {},
        desktopSidebarOpen: true,
        onToggleDesktopSidebar: () => {},
        desktopLabOpen: true,
        onToggleDesktopLab: () => {},
        isTouchMobile: false,
        isMobileKeyboardOpen: false,
        mobileViewportHeight: null,
      }),
    );

    assert.ok(html.includes('学习设置'));
    assert.ok(!html.includes('直接问答'));
    // During streaming thinking, neither the thinking text nor the old "正在思考..." brain header is shown
    assert.ok(!html.includes('STREAMING_INTERNAL_REASONING_TEXT'));
    assert.ok(!html.includes('正在思考...'));

    // Settled message has collapsed "查看推理过程" button without showing its body by default
    assert.ok(html.includes('查看推理过程'));
    assert.ok(!html.includes('SETTLED_INTERNAL_REASONING_TEXT'));

    // Inside the message stream (<article>), no Brain icon is rendered (Brain only exists in ComposerBar toolbar)
    const articleMatches = html.match(/<article[\s\S]*?<\/article>/g) ?? [];
    assert.equal(articleMatches.length, 2);
    for (const articleHtml of articleMatches) {
      assert.ok(!articleHtml.includes('lucide-brain'));
    }
  });
});
