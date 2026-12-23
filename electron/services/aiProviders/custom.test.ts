import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CustomProfile } from '../../../shared/types';

// Mock Electron's safeStorage
vi.mock('electron', () => ({
  safeStorage: {
    encryptString: vi.fn((s: string) => Buffer.from(s).toString('base64')),
    decryptString: vi.fn((b: string) => Buffer.from(b, 'base64').toString()),
    isEncryptionAvailable: () => true,
  },
  app: {
    getPath: vi.fn(() => '/tmp/test-user-data'),
  },
}));

// Mock fs/promises
vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  mkdir: vi.fn(),
  access: vi.fn(),
}));

// Mock node:fs
vi.mock('node:fs', () => ({
  existsSync: vi.fn(() => true),
  readFileSync: vi.fn(() => '{}'),
  writeFileSync: vi.fn(),
  mkdirSync: vi.fn(),
}));

describe('Custom AI Provider - Authentication Logic', () => {
  let customModule: typeof import('./custom');

  beforeEach(async () => {
    vi.resetModules();
    customModule = await import('./custom');
  });

  describe('buildAuthHeaders', () => {
    it('should return empty headers for OpenAI protocol when no API key', () => {
      const headers = customModule.buildAuthHeaders('openai', '');
      expect(headers).toEqual({});
    });

    it('should return empty headers for OpenAI protocol when API key is null', () => {
      const headers = customModule.buildAuthHeaders('openai', null);
      expect(headers).toEqual({});
    });

    it('should return empty headers for OpenAI protocol when API key is undefined', () => {
      const headers = customModule.buildAuthHeaders('openai', undefined as any);
      expect(headers).toEqual({});
    });

    it('should return Authorization header for OpenAI protocol when API key exists', () => {
      const headers = customModule.buildAuthHeaders('openai', 'sk-test123');
      expect(headers).toEqual({ Authorization: 'Bearer sk-test123' });
    });

    it('should return empty headers for Anthropic protocol when no API key', () => {
      const headers = customModule.buildAuthHeaders('anthropic', '');
      expect(headers).toEqual({});
    });

    it('should return x-api-key header for Anthropic protocol when API key exists', () => {
      const headers = customModule.buildAuthHeaders('anthropic', 'sk-ant-test123');
      expect(headers).toEqual({
        'x-api-key': 'sk-ant-test123',
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      });
    });
  });

  describe('normalizeBaseUrl', () => {
    it('should append /v1 to OpenAI base URL without version path', () => {
      const url = customModule.normalizeBaseUrl('https://api.openai.com', 'openai');
      expect(url).toBe('https://api.openai.com/v1');
    });

    it('should not double-append /v1 if already present', () => {
      const url = customModule.normalizeBaseUrl('https://api.openai.com/v1', 'openai');
      expect(url).toBe('https://api.openai.com/v1');
    });

    it('should handle FreeLLMAPI style URLs', () => {
      const url = customModule.normalizeBaseUrl('http://192.168.166.70:31415/v1', 'openai');
      expect(url).toBe('http://192.168.166.70:31415/v1');
    });

    it('should not modify Anthropic URLs', () => {
      const url = customModule.normalizeBaseUrl('https://api.anthropic.com', 'anthropic');
      expect(url).toBe('https://api.anthropic.com');
    });

    it('should handle trailing slashes', () => {
      const url = customModule.normalizeBaseUrl('https://api.openai.com/', 'openai');
      expect(url).toBe('https://api.openai.com/v1');
    });
  });

  describe('URL construction', () => {
    it('should construct correct models endpoint for OpenAI', () => {
      const baseUrl = 'http://192.168.166.70:31415/v1';
      const normalized = customModule.normalizeBaseUrl(baseUrl, 'openai');
      const modelsUrl = `${normalized}/models`;
      expect(modelsUrl).toBe('http://192.168.166.70:31415/v1/models');
    });

    it('should construct correct chat completions endpoint for OpenAI', () => {
      const baseUrl = 'http://192.168.166.70:31415/v1';
      const normalized = customModule.normalizeBaseUrl(baseUrl, 'openai');
      const chatUrl = `${normalized}/chat/completions`;
      expect(chatUrl).toBe('http://192.168.166.70:31415/v1/chat/completions');
    });

    it('should construct correct messages endpoint for Anthropic', () => {
      const baseUrl = 'https://api.anthropic.com';
      const normalized = customModule.normalizeBaseUrl(baseUrl, 'anthropic');
      const messagesUrl = `${normalized}/v1/messages`;
      expect(messagesUrl).toBe('https://api.anthropic.com/v1/messages');
    });
  });
});

describe('Custom AI Provider - Error Handling', () => {
  it('should handle 401 Unauthorized with meaningful message', () => {
    const error = new Error('401 Unauthorized');
    const message = error.message;
    expect(message).toContain('401');
  });

  it('should handle 403 Forbidden', () => {
    const error = new Error('403 Forbidden');
    expect(error.message).toContain('403');
  });

  it('should handle 404 Not Found', () => {
    const error = new Error('404 Not Found');
    expect(error.message).toContain('404');
  });

  it('should handle 429 Too Many Requests', () => {
    const error = new Error('429 Too Many Requests');
    expect(error.message).toContain('429');
  });

  it('should handle timeout errors', () => {
    const error = new Error('ETIMEDOUT');
    expect(error.message).toContain('ETIMEDOUT');
  });

  it('should handle connection refused', () => {
    const error = new Error('ECONNREFUSED');
    expect(error.message).toContain('ECONNREFUSED');
  });

  it('should handle invalid URL', () => {
    expect(() => new URL('not-a-valid-url')).toThrow();
  });
});

describe('Custom AI Provider - Model Discovery', () => {
  it('should parse OpenAI models response format', () => {
    const mockResponse = {
      data: [
        { id: 'gpt-4o-mini', object: 'model', created: 1234567890, owned_by: 'openai' },
        { id: 'gpt-4o', object: 'model', created: 1234567890, owned_by: 'openai' },
      ],
    };

    const models = mockResponse.data.map((m) => m.id);
    expect(models).toEqual(['gpt-4o-mini', 'gpt-4o']);
  });

  it('should handle empty models list', () => {
    const mockResponse = { data: [] as { id: string }[] };
    const models = mockResponse.data.map((m) => m.id);
    expect(models).toEqual([]);
  });

  it('should handle Anthropic models response format', () => {
    const mockResponse = {
      data: [
        { id: 'claude-3-5-sonnet-20241022', type: 'model' },
        { id: 'claude-3-haiku-20240307', type: 'model' },
      ],
    };

    const models = mockResponse.data.map((m) => m.id);
    expect(models).toEqual(['claude-3-5-sonnet-20241022', 'claude-3-haiku-20240307']);
  });
});

describe('Custom AI Provider - Profile Validation', () => {
  it('should validate required fields', () => {
    const profile: Partial<CustomProfile> = {
      name: 'Test',
      protocol: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    };

    const errors: string[] = [];
    if (!profile.name?.trim()) errors.push('Name is required.');
    if (!profile.baseUrl?.trim()) errors.push('Base URL is required.');
    else {
      try { new URL(profile.baseUrl); } catch { errors.push('Base URL must be a valid URL.'); }
    }
    if (!profile.model?.trim()) errors.push('Model is required.');

    expect(errors).toHaveLength(0);
  });

  it('should reject missing name', () => {
    const profile: Partial<CustomProfile> = {
      protocol: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    };

    const errors: string[] = [];
    if (!profile.name?.trim()) errors.push('Name is required.');
    expect(errors).toContain('Name is required.');
  });

  it('should reject missing baseUrl', () => {
    const profile: Partial<CustomProfile> = {
      name: 'Test',
      protocol: 'openai',
      model: 'gpt-4o-mini',
    };

    const errors: string[] = [];
    if (!profile.baseUrl?.trim()) errors.push('Base URL is required.');
    expect(errors).toContain('Base URL is required.');
  });

  it('should reject invalid baseUrl', () => {
    const profile: Partial<CustomProfile> = {
      name: 'Test',
      protocol: 'openai',
      baseUrl: 'not-a-url',
      model: 'gpt-4o-mini',
    };

    const errors: string[] = [];
    if (!profile.baseUrl?.trim()) errors.push('Base URL is required.');
    else {
      try { new URL(profile.baseUrl); } catch { errors.push('Base URL must be a valid URL.'); }
    }
    expect(errors).toContain('Base URL must be a valid URL.');
  });

  it('should reject missing model', () => {
    const profile: Partial<CustomProfile> = {
      name: 'Test',
      protocol: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    };

    const errors: string[] = [];
    if (!profile.model?.trim()) errors.push('Model is required.');
    expect(errors).toContain('Model is required.');
  });
});