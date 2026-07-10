import type { AttributeRow, BranchRow, NoteRow } from "@triliumnext/commons";
import { getLog } from "./log";
import { getSql } from "./sql";
import becca from "../becca/becca";
import BNote from "../becca/entities/bnote";
import BBranch from "../becca/entities/bbranch";
import BAttribute from "../becca/entities/battribute";
import ws from "./ws";
import { getCurrentLoadedUserId } from "../becca/becca_loader";

export class LazyLoadService {
    private static instance: LazyLoadService;
    private loadingQueue: Map<string, Promise<void>> = new Map();
    private loadedSubtrees: Set<string> = new Set();

    static getInstance(): LazyLoadService {
        if (!LazyLoadService.instance) {
            LazyLoadService.instance = new LazyLoadService();
        }
        return LazyLoadService.instance;
    }

    async loadSubtree(noteId: string, maxDepth: number = 2): Promise<void> {
        if (this.loadedSubtrees.has(noteId)) {
            return;
        }

        if (this.loadingQueue.has(noteId)) {
            await this.loadingQueue.get(noteId);
            return;
        }

        const loadPromise = this._doLoadSubtree(noteId, maxDepth);
        this.loadingQueue.set(noteId, loadPromise);

        try {
            await loadPromise;
            this.loadedSubtrees.add(noteId);
        } finally {
            this.loadingQueue.delete(noteId);
        }
    }

    private async _doLoadSubtree(parentNoteId: string, depth: number): Promise<void> {
        if (depth <= 0) return;

        const userId = getCurrentLoadedUserId();
        const sql = getSql();

        const childRows: NoteRow[] = sql.getRawRows(
            `SELECT n.noteId, n.title, n.type, n.mime, n.isProtected, n.blobId, n.dateCreated, n.dateModified, n.utcDateCreated, n.utcDateModified, n.userId 
             FROM notes n 
             INNER JOIN branches b ON n.noteId = b.noteId 
             WHERE b.parentNoteId = ? AND n.isDeleted = 0 AND b.isDeleted = 0
             ${userId ? 'AND (n.userId = ? OR n.userId IS NULL)' : ''}
             ORDER BY b.notePosition`,
            userId ? [parentNoteId, userId] : [parentNoteId]
        );

        for (const row of childRows) {
            if (!becca.notes[row.noteId]) {
                const note = new BNote().update(row).init();

                const branchRows = sql.getRawRows<BranchRow>(
                    `SELECT branchId, noteId, parentNoteId, prefix, notePosition, isExpanded, utcDateModified 
                     FROM branches WHERE noteId = ? AND isDeleted = 0`,
                    [row.noteId]
                );

                for (const branchRow of branchRows) {
                    new BBranch().update(branchRow).init();
                }

                const attrRows = sql.getRawRows<AttributeRow>(
                    `SELECT attributeId, noteId, type, name, value, isInheritable, position, utcDateModified 
                     FROM attributes WHERE noteId = ? AND isDeleted = 0`,
                    [row.noteId]
                );

                for (const attrRow of attrRows) {
                    new BAttribute().update(attrRow).init();
                }

                await this._doLoadSubtree(row.noteId, depth - 1);
            }
        }
    }

    async loadNoteWithChildren(noteId: string): Promise<void> {
        const sql = getSql();
        const userId = getCurrentLoadedUserId();

        if (becca.notes[noteId]) {
            return;
        }

        const noteRow = sql.getRow<NoteRow | null>(
            `SELECT noteId, title, type, mime, isProtected, blobId, dateCreated, dateModified, utcDateCreated, utcDateModified, userId 
             FROM notes WHERE noteId = ? AND isDeleted = 0
             ${userId ? 'AND (userId = ? OR userId IS NULL)' : ''}`,
            userId ? [noteId, userId] : [noteId]
        );

        if (!noteRow) {
            getLog().info(`[LAZY-LOAD] Note ${noteId} not found or access denied`);
            return;
        }

        new BNote().update(noteRow).init();

        const branchRows = sql.getRawRows<BranchRow>(
            `SELECT branchId, noteId, parentNoteId, prefix, notePosition, isExpanded, utcDateModified 
             FROM branches WHERE noteId = ? AND isDeleted = 0`,
            [noteId]
        );

        for (const branchRow of branchRows) {
            new BBranch().update(branchRow).init();
        }

        const attrRows = sql.getRawRows<AttributeRow>(
            `SELECT attributeId, noteId, type, name, value, isInheritable, position, utcDateModified 
             FROM attributes WHERE noteId = ? AND isDeleted = 0`,
            [noteId]
        );

        for (const attrRow of attrRows) {
            new BAttribute().update(attrRow).init();
        }
    }

    async prefetchSiblings(noteId: string): Promise<void> {
        const note = becca.getNote(noteId);
        if (!note || !note.parents.length) return;

        const parentId = note.parents[0].noteId;

        await this.loadSubtree(parentId, 1);
    }

    clearSubtreeCache(noteId?: string) {
        if (noteId) {
            this.loadedSubtrees.delete(noteId);
        } else {
            this.loadedSubtrees.clear();
        }
        getLog().info(`[LAZY-LOAD] Subtree cache cleared${noteId ? ` for ${noteId}` : ''}`);
    }

    notifyFrontendTreeUpdate(noteId: string) {
        ws.sendToAllClients({
            type: 'tree-changes',
            noteId: noteId
        });
    }
}

export default LazyLoadService.getInstance();