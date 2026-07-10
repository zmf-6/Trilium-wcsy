import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LazyLoadService } from './lazy_load_service';
import becca from '../becca/becca';
import { loadLazy, getCurrentLoadedUserId, clearUserCache } from '../becca/becca_loader';

vi.mock('../becca/becca', () => ({
    default: {
        notes: {},
        branches: {},
        attributes: {},
        reset: vi.fn(),
        loaded: false
    }
}));

vi.mock('../services/sql', () => ({
    getSql: () => ({
        getRawRows: vi.fn(() => []),
        getRow: vi.fn(() => null),
        getRows: vi.fn(() => []),
        disableSlowQueryLogging: vi.fn((fn) => fn())
    })
}));

vi.mock('../services/log', () => ({
    getLog: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
    })
}));

vi.mock('../services/ws', () => ({
    default: {
        sendToAllClients: vi.fn(),
        reloadFrontend: vi.fn()
    }
}));

describe('LazyLoadService', () => {
    let service: LazyLoadService;

    beforeEach(() => {
        service = LazyLoadService.getInstance();
        service.clearSubtreeCache();
    });

    describe('loadSubtree', () => {
        it('should skip if subtree already loaded', async () => {
            const noteId = 'test-note-id';
            
            (service as any).loadedSubtrees.add(noteId);
            
            await service.loadSubtree(noteId);
            
            expect(service['loadingQueue'].has(noteId)).toBe(false);
        });

        it('should handle concurrent calls to same noteId', async () => {
            const noteId = 'concurrent-note';
            
            const promise1 = service.loadSubtree(noteId);
            const promise2 = service.loadSubtree(noteId);
            
            await Promise.all([promise1, promise2]);
            
            expect(service['loadedSubtrees'].has(noteId)).toBe(true);
        });
    });

    describe('clearSubtreeCache', () => {
        it('should clear specific subtree cache', () => {
            const noteId = 'note-to-clear';
            (service as any).loadedSubtrees.add(noteId);
            
            service.clearSubtreeCache(noteId);
            
            expect(service['loadedSubtrees'].has(noteId)).toBe(false);
        });

        it('should clear all caches when no noteId provided', () => {
            (service as any).loadedSubtrees.add('note-1');
            (service as any).loadedSubtrees.add('note-2');
            
            service.clearSubtreeCache();
            
            expect(service['loadedSubtrees'].size).toBe(0);
        });
    });
});

describe('Lazy Loading Integration', () => {
    beforeEach(() => {
        clearUserCache();
    });

    describe('loadLazy', () => {
        it('should track current user after loading', () => {
            const testUserId = 'user-123';
            
            loadLazy(testUserId);
            
            expect(getCurrentLoadedUserId()).toBe(testUserId);
        });

        it('should set userId to null for system-only load', () => {
            loadLazy();
            
            expect(getCurrentLoadedUserId()).toBe(null);
        });
    });

    describe('clearUserCache', () => {
        it('should clear current user tracking', () => {
            loadLazy('user-abc');
            expect(getCurrentLoadedUserId()).toBe('user-abc');
            
            clearUserCache();
            
            expect(getCurrentUserId()).toBe(null);
        });
    });
});