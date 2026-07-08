import type { Request } from "express";

import becca from "../../becca/becca.js";
import * as cls from "../../services/context.js";
import dateNoteService from "../../services/date_notes.js";
import specialNotesService, { type LauncherType } from "../../services/special_notes.js";
import { getCurrentUserId } from "../../services/user_context.js";
import { getSql } from "../../services/sql/index.js";

function getInboxNote(req: Request<{ date: string }>) {
    return specialNotesService.getInboxNote(req.params.date);
}

function getDayNote(req: Request<{ date: string }>) {
    const calendarRootId = req.query.calendarRootId;
    const calendarRoot = typeof calendarRootId === "string" ? becca.getNoteOrThrow(calendarRootId) : null;
    return dateNoteService.getDayNote(req.params.date, calendarRoot);
}

function getWeekFirstDayNote(req: Request<{ date: string }>) {
    return dateNoteService.getWeekFirstDayNote(req.params.date);
}

function getWeekNote(req: Request<{ week: string }>) {
    return dateNoteService.getWeekNote(req.params.week);
}

function getMonthNote(req: Request<{ month: string }>) {
    return dateNoteService.getMonthNote(req.params.month);
}

function getQuarterNote(req: Request<{ quarter: string }>) {
    return dateNoteService.getQuarterNote(req.params.quarter);
}

function getYearNote(req: Request<{ year: string }>) {
    return dateNoteService.getYearNote(req.params.year);
}

function getDayNotesForMonth(req: Request) {
    const month = req.params.month;
    const calendarRoot = req.query.calendarRoot;
    const userId = getCurrentUserId();  // Get current user's ID for filtering
    
    // Build base query to find date notes with optional user isolation
    let query = `
        SELECT
            attr.value AS date,
            notes.noteId,
            notes.userId AS note_userId
        FROM notes
        JOIN attributes attr USING(noteId)
        WHERE notes.isDeleted = 0
            AND attr.isDeleted = 0
            AND attr.type = 'label'
            AND attr.name = 'dateNote'
            AND attr.value LIKE ? || '%'`;
    
    let queryParams: any[] = [month];

    const sql = getSql();
    
    // Apply strict userId filtering in multi-user mode
    if (userId) {
        query += ` AND (notes.userId = ? OR notes.userId IS NULL)`;
        queryParams.push(userId);
    }

    if (calendarRoot) {
        // If calendar root is specified, filter by ancestor relationship
        const rows = sql.getRows<{ date: string; noteId: string; note_userId: string | null }>(query, queryParams);
        const result: Record<string, string> = {};
        
        for (const { date, noteId, note_userId } of rows) {
            // Double-check user ownership at application level
            if (userId && note_userId && note_userId !== userId) {
                continue;  // Skip other users' notes in strict mode
            }
            
            const note = becca.getNote(noteId);
            if (note?.hasAncestor(String(calendarRoot))) {
                result[date] = noteId;
            }
        }

        return result;
    }
    
    // Return filtered results (with userId check)
    const allResults = sql.getMap(query, queryParams) as Record<string, string>;
    
    // Application-level security: double-check each note's userId
    if (!userId) {
        return allResults;  // Single user mode: return all
    }
    
    // Multi-user mode: verify each returned note belongs to current user
    const filteredResult: Record<string, string> = {};
    for (const [date, noteId] of Object.entries(allResults)) {
        const note = becca.getNote(noteId);
        if (note) {
            const noteUserId = (note as any).userId;
            
            // Only include notes that belong to current user OR system/public notes
            if (!noteUserId || noteUserId === userId) {
                filteredResult[date] = noteId;
            }
            // Skip notes belonging to other users
        }
    }
    
    return filteredResult;
}

async function saveSqlConsole(req: Request) {
    return await specialNotesService.saveSqlConsole(req.body.sqlConsoleNoteId);
}

function createSqlConsole() {
    return specialNotesService.createSqlConsole();
}

function saveSearchNote(req: Request) {
    return specialNotesService.saveSearchNote(req.body.searchNoteId);
}

function createSearchNote(req: Request) {
    const hoistedNote = getHoistedNote();
    const searchString = req.body.searchString || "";
    const ancestorNoteId = req.body.ancestorNoteId || hoistedNote?.noteId;

    return specialNotesService.createSearchNote(searchString, ancestorNoteId);
}

function getHoistedNote() {
    return becca.getNote(cls.getHoistedNoteId());
}

function createLauncher(req: Request<{ parentNoteId: string, launcherType: string }>) {
    return specialNotesService.createLauncher({
        parentNoteId: req.params.parentNoteId,
        // TODO: Validate the parameter
        launcherType: req.params.launcherType as LauncherType
    });
}

function resetLauncher(req: Request<{ noteId: string }>) {
    return specialNotesService.resetLauncher(req.params.noteId);
}

function createOrUpdateScriptLauncherFromApi(req: Request) {
    return specialNotesService.createOrUpdateScriptLauncherFromApi(req.body);
}

export default {
    getInboxNote,
    getDayNote,
    getWeekFirstDayNote,
    getWeekNote,
    getMonthNote,
    getQuarterNote,
    getYearNote,
    getDayNotesForMonth,
    createSqlConsole,
    saveSqlConsole,
    createSearchNote,
    saveSearchNote,
    createLauncher,
    resetLauncher,
    createOrUpdateScriptLauncherFromApi
};