import type { Request } from "express";

import becca from "../../becca/becca.js";
import attributeFormatter from "../../services/attribute_formatter.js";
import bulkActionService from "../../services/bulk_actions.js";
import hoistedNoteService from "../../services/hoisted_note.js";
import SearchContext from "../../services/search/search_context.js";
import type SearchResult from "../../services/search/search_result.js";
import searchService, { EMPTY_RESULT, type SearchNoteResult } from "../../services/search/services/search.js";
import { ValidationError } from "../../errors.js";
import becca_service from "../../becca/becca_service.js";
import { getHoistedNoteId } from "../../services/context.js";
import { getCurrentUserId } from "../../services/user_context.js";

function searchFromNote(req: Request<{ noteId: string }>): SearchNoteResult {
    const note = becca.getNoteOrThrow(req.params.noteId);

    /* v8 ignore next 4 -- unreachable: getNoteOrThrow already throws on a missing note */
    if (!note) {
        // this can be triggered from recent changes, and it's harmless to return an empty list rather than fail
        return EMPTY_RESULT;
    }

    if (note.type !== "search") {
        throw new ValidationError(`Note '${req.params.noteId}' is not a search note.`);
    }

    return searchService.searchFromNote(note);
}

function searchAndExecute(req: Request<{ noteId: string }>) {
    const note = becca.getNoteOrThrow(req.params.noteId);

    /* v8 ignore next 4 -- unreachable: getNoteOrThrow already throws on a missing note */
    if (!note) {
        // this can be triggered from recent changes, and it's harmless to return an empty list rather than fail
        return [];
    }

    if (note.type !== "search") {
        throw new ValidationError(`Note '${req.params.noteId}' is not a search note.`);
    }

    const { searchResultNoteIds } = searchService.searchFromNote(note);

    bulkActionService.executeActionsFromNote(note, searchResultNoteIds);
}

function quickSearch(req: Request<{ searchString: string }>) {
    const { searchString } = req.params;
    const userId = getCurrentUserId();

    const searchContext = new SearchContext({
        fastSearch: false,
        includeArchivedNotes: false,
        includeHiddenNotes: true,
        fuzzyAttributeSearch: true,
        ignoreInternalAttributes: true,
        ancestorNoteId: hoistedNoteService.isHoistedInHiddenSubtree() ? "root" : hoistedNoteService.getHoistedNoteId()
    });

    // Execute search with our context
    let allSearchResults = searchService.findResultsWithQuery(searchString, searchContext);
    
    // 🔑 CRITICAL: Filter results by userId in multi-user mode to prevent data leakage!
    if (userId) {
        allSearchResults = allSearchResults.filter((result) => {
            const note = becca.getNote(result.noteId);
            if (!note) return false;
            
            const noteUserId = (note as any).userId;
            
            if (noteUserId === userId) return true;
            if (!noteUserId && isSystemNoteOrResource(result.noteId)) return true;
            
            return false;
        });
    }
    
    const trimmed = allSearchResults.slice(0, 200);

    // Extract snippets using highlightedTokens from our context
    for (const result of trimmed) {
        result.contentSnippet = searchService.extractContentSnippet(result.noteId, searchContext.highlightedTokens);
        result.attributeSnippet = searchService.extractAttributeSnippet(result.noteId, searchContext.highlightedTokens);
    }

    // Highlight the results
    searchService.highlightSearchResults(trimmed, searchContext.highlightedTokens, searchContext.ignoreInternalAttributes);

    // Map to API format
    const searchResults = trimmed.map((result) => {
        const { title, icon } = becca_service.getNoteTitleAndIcon(result.noteId);
        return {
            notePath: result.notePath,
            noteTitle: title,
            notePathTitle: result.notePathTitle,
            highlightedNotePathTitle: result.highlightedNotePathTitle,
            contentSnippet: result.contentSnippet,
            highlightedContentSnippet: result.highlightedContentSnippet,
            attributeSnippet: result.attributeSnippet,
            highlightedAttributeSnippet: result.highlightedAttributeSnippet,
            icon
        };
    });

    const resultNoteIds = searchResults.map((result) => result.notePath.split("/").pop()).filter(Boolean) as string[];

    return {
        searchResultNoteIds: resultNoteIds,
        searchResults,
        error: searchContext.getError()
    };
}

// System note IDs visible in search results for all users
function isSystemNoteOrResource(noteId: string): boolean {
    const SYSTEM_NOTE_IDS = new Set([
        "root", "_hidden", "_search", "_globalNoteMap", "_sqlConsole",
        "_llmChat", "_share", "_bulkAction", "_taskStates",
        "_taskStateNone", "_taskStateDoing", "_taskStateDone",
        "_taskStateMaybe", "_taskStateCancelled",
        "_lbRoot", "_lbAvailableLaunchers", "_lbVisibleLaunchers",
        "_options", "_help", "_etapiTokens", "_mobileRoot"
    ]);
    
    return SYSTEM_NOTE_IDS.has(noteId) || 
           noteId.startsWith("_help_") || 
           noteId.startsWith("_template_");
}

function search(req: Request<{ searchString: string }>) {
    const { searchString } = req.params;
    const userId = getCurrentUserId();

    const searchContext = new SearchContext({
        fastSearch: false,
        includeArchivedNotes: true,
        fuzzyAttributeSearch: false,
        ignoreHoistedNote: true
    });

    let results = searchService.findResultsWithQuery(searchString, searchContext).map((sr) => sr.noteId);
    
    // 🔑 Filter by userId in multi-user mode to prevent cross-user data exposure
    if (userId) {
        results = results.filter(noteId => {
            const note = becca.getNote(noteId);
            if (!note) return false;
            
            const noteUserId = (note as any).userId;
            
            if (noteUserId === userId) return true;
            if (!noteUserId && isSystemNoteOrResource(noteId)) return true;
            
            return false;
        });
    }
    
    return results;
}

function getRelatedNotes(req: Request) {
    const attr = req.body;
    const userId = getCurrentUserId();

    const searchSettings = {
        fastSearch: true,
        includeArchivedNotes: false,
        fuzzyAttributeSearch: false
    };

    let matchingNameAndValue = searchService.findResultsWithQuery(attributeFormatter.formatAttrForSearch(attr, true), new SearchContext(searchSettings));
    let matchingName = searchService.findResultsWithQuery(attributeFormatter.formatAttrForSearch(attr, false), new SearchContext(searchSettings));

    // 🔑 Filter by userId in multi-user mode to prevent cross-user data exposure
    if (userId) {
        matchingNameAndValue = matchingNameAndValue.filter((result) => {
            const note = becca.getNote(result.noteId);
            if (!note) return false;
            
            const noteUserId = (note as any).userId;
            
            if (noteUserId === userId) return true;
            if (!noteUserId && isSystemNoteOrResource(result.noteId)) return true;
            
            return false;
        });
        
        matchingName = matchingName.filter((result) => {
            const note = becca.getNote(result.noteId);
            if (!note) return false;
            
            const noteUserId = (note as any).userId;
            
            if (noteUserId === userId) return true;
            if (!noteUserId && isSystemNoteOrResource(result.noteId)) return true;
            
            return false;
        });
    }

    const results: SearchResult[] = [];

    const allResults = matchingNameAndValue.concat(matchingName);

    const allResultNoteIds = new Set();

    for (const record of allResults) {
        allResultNoteIds.add(record.noteId);
    }

    for (const record of allResults) {
        if (results.length >= 20) {
            break;
        }

        if (results.find((res) => res.noteId === record.noteId)) {
            continue;
        }

        results.push(record);
    }

    return {
        count: allResultNoteIds.size,
        results
    };
}

function searchTemplates() {
    const userId = getCurrentUserId();
    const query = getHoistedNoteId() === "root" ? "#template" : "#template OR #workspaceTemplate";

    let templates = searchService
        .searchNotes(query, {
            includeArchivedNotes: true,
            ignoreHoistedNote: false
        })
        .map((note) => note.noteId);
    
    // 🔑 Filter templates by userId in multi-user mode
    if (userId) {
        templates = templates.filter(noteId => {
            const note = becca.getNote(noteId);
            if (!note) return false;
            
            const noteUserId = (note as any).userId;
            
            if (noteUserId === userId) return true;
            if (!noteUserId && isSystemNoteOrResource(noteId)) return true;
            
            return false;
        });
    }
    
    return templates;
}

export default {
    searchFromNote,
    searchAndExecute,
    getRelatedNotes,
    quickSearch,
    search,
    searchTemplates
};