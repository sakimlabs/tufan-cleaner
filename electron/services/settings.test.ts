import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock Electron's safeStorage
const mockSafeStorage = {
  encryptString: vi.fn((s: string) => Buffer.from(s).toString('base64')),
  decryptString: vi.fn((b: string) => Buffer.from(b, 'base64').toString()),
  isEncryptionAvailable: vi.fn(() => true),
  getSelectedStorageBackend: vi.fn(() => 'keychain'),
};

vi.mock('electron', () => ({
  safeStorage: mockSafeStorage,
  app: {
    getPath: vi.fn(() => '/tmp/test-user-data'),
  },
}));

// Mock node:fs/promises properly with importOriginal
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    readFile: vi.fn(),
    writeFile: vi.fn(),
    mkdir: vi.fn().mockResolvedValue(undefined),
    access: vi.fn().mockResolvedValue(undefined),
  };
});

// Mock node:fs with importOriginal
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    existsSync: vi.fn(() => true),
    readFileSync: vi.fn(() => '{}'),
    writeFileSync: vi.fn(),
    mkdirSync: vi.fn(),
  };
});

// Mock node:path with importOriginal
vi.mock('node:path', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    join: vi.fn((...args: string[]) => args.join('/')),
    dirname: vi.fn((p: string) => p.split('/').slice(0, -1).join('/') || '/'),
  };
});

describe('Settings - Custom Profile Credentials', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();

    // Reset safeStorage mocks
    mockSafeStorage.encryptString.mockImplementation((s: string) => Buffer.from(s).toString('base64'));
    mockSafeStorage.decryptString.mockImplementation((b: string) => Buffer.from(b, 'base64').toString());
    mockSafeStorage.isEncryptionAvailable.mockReturnValue(true);
    mockSafeStorage.getSelectedStorageBackend.mockReturnValue('keychain');

    await import('./settings');
  });

  // Use valid-length API keys (min 20 chars, no spaces)
  const VALID_KEY = 'sk-test12345678901234';
  const VALID_KEY_2 = 'sk-secret1234567890123';
  const VALID_KEY_A = 'sk-key-aaaaaaaaaaaaaaa';
  const VALID_KEY_B = 'sk-key-bbbbbbbbbbbbbbb';
  const VALID_OLD_KEY = 'sk-old-key123456789012';
  const VALID_NEW_KEY = 'sk-new-key123456789012';

  describe('setCustomProfileKey', () => {
    it('should encrypt and store a non-empty API key', async () => {
      const { setCustomProfileKey, getCustomProfileKey, hasCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('test-profile', VALID_KEY);

      const hasKey = await hasCustomProfileKey('test-profile');
      expect(hasKey).toBe(true);

      const key = await getCustomProfileKey('test-profile');
      expect(key).toBe(VALID_KEY);
    });

    it('should remove credential when key is null', async () => {
      const { setCustomProfileKey, getCustomProfileKey, hasCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('test-profile', VALID_KEY);
      await setCustomProfileKey('test-profile', null);

      const hasKey = await hasCustomProfileKey('test-profile');
      expect(hasKey).toBe(false);

      const key = await getCustomProfileKey('test-profile');
      expect(key).toBeNull();
    });

    it('should remove credential when key is empty string', async () => {
      const { setCustomProfileKey, getCustomProfileKey, hasCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('test-profile', VALID_KEY);
      await setCustomProfileKey('test-profile', '');

      const hasKey = await hasCustomProfileKey('test-profile');
      expect(hasKey).toBe(false);

      const key = await getCustomProfileKey('test-profile');
      expect(key).toBeNull();
    });
  });

  describe('getCustomProfileKey', () => {
    it('should return null for non-existent profile', async () => {
      const { getCustomProfileKey } = await import('./settings');

      const key = await getCustomProfileKey('non-existent');
      expect(key).toBeNull();
    });

    it('should return decrypted key for existing profile', async () => {
      const { setCustomProfileKey, getCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('test-profile', VALID_KEY_2);
      const key = await getCustomProfileKey('test-profile');
      expect(key).toBe(VALID_KEY_2);
    });
  });

  describe('hasCustomProfileKey', () => {
    it('should return false for non-existent profile', async () => {
      const { hasCustomProfileKey } = await import('./settings');

      const hasKey = await hasCustomProfileKey('non-existent');
      expect(hasKey).toBe(false);
    });

    it('should return true for profile with key', async () => {
      const { setCustomProfileKey, hasCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('test-profile', VALID_KEY);
      const hasKey = await hasCustomProfileKey('test-profile');
      expect(hasKey).toBe(true);
    });

    it('should return false after key removal', async () => {
      const { setCustomProfileKey, hasCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('test-profile', VALID_KEY);
      await setCustomProfileKey('test-profile', null);
      const hasKey = await hasCustomProfileKey('test-profile');
      expect(hasKey).toBe(false);
    });
  });

  describe('Profile isolation', () => {
    it('should not leak credentials between profiles', async () => {
      const { setCustomProfileKey, getCustomProfileKey, hasCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('profile-a', VALID_KEY_A);
      await setCustomProfileKey('profile-b', VALID_KEY_B);

      const keyA = await getCustomProfileKey('profile-a');
      const keyB = await getCustomProfileKey('profile-b');

      expect(keyA).toBe(VALID_KEY_A);
      expect(keyB).toBe(VALID_KEY_B);
      expect(keyA).not.toBe(keyB);

      // Check hasKey for both
      expect(await hasCustomProfileKey('profile-a')).toBe(true);
      expect(await hasCustomProfileKey('profile-b')).toBe(true);
    });

    it('should handle multiple keys for same profile (overwrite)', async () => {
      const { setCustomProfileKey, getCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('test-profile', VALID_OLD_KEY);
      await setCustomProfileKey('test-profile', VALID_NEW_KEY);

      const key = await getCustomProfileKey('test-profile');
      expect(key).toBe(VALID_NEW_KEY);
    });
  });

  describe('Encryption', () => {
    it('should use safeStorage for encryption', async () => {
      const { setCustomProfileKey, getCustomProfileKey } = await import('./settings');

      await setCustomProfileKey('test-profile', VALID_KEY);

      // Verify encryptString was called
      expect(mockSafeStorage.encryptString).toHaveBeenCalledWith(VALID_KEY);

      await getCustomProfileKey('test-profile');
      // Verify decryptString was called
      expect(mockSafeStorage.decryptString).toHaveBeenCalled();
    });

    it('should throw when encryption is unavailable and key is non-empty', async () => {
      // Mock encryption unavailable
      mockSafeStorage.isEncryptionAvailable.mockReturnValue(false);
      mockSafeStorage.getSelectedStorageBackend.mockReturnValue('basic_text');

      vi.resetModules();
      const { setCustomProfileKey } = await import('./settings');

      await expect(setCustomProfileKey('test-profile', VALID_KEY)).rejects.toThrow(
        'Secure storage is not available on this system'
      );
    });

    it('should allow removing key when encryption is unavailable', async () => {
      mockSafeStorage.isEncryptionAvailable.mockReturnValue(false);
      mockSafeStorage.getSelectedStorageBackend.mockReturnValue('basic_text');

      vi.resetModules();
      const { setCustomProfileKey, hasCustomProfileKey } = await import('./settings');

      // Should not throw when removing a key (null/empty)
      await setCustomProfileKey('test-profile', null);
      await setCustomProfileKey('test-profile', '');

      const hasKey = await hasCustomProfileKey('test-profile');
      expect(hasKey).toBe(false);
    });
  });
});