/**
 * @module
 *
 * Options are key-value pairs that are used to store information such as user preferences (for example
 * the current theme, sync server information), but also information about the state of the application.
 *
 * Although options internally are represented as strings, their value can be interpreted as a number or
 * boolean by calling the appropriate methods from this service (e.g. {@link #getOptionInt}).\
 *
 * Generally options are shared across multiple instances of the application via the sync mechanism,
 * however it is possible to have options that are local to an instance. For example, the user can select
 * a theme on a device and it will not affect other devices.
 *
 * Multi-user SSO support: Options are now scoped per userId. Each user gets their own set of options,
 * with fallback to global (userId=NULL) defaults for any option not yet overridden by the user.
 */

import becca from "../becca/becca.js";
import BOption from "../becca/entities/boption.js";
import type { OptionRow } from "@triliumnext/commons";
import type { FilterOptionsByType, OptionDefinitions, OptionMap, OptionNames } from "@triliumnext/commons";
import { getSql } from "./sql/index.js";
import { getCurrentUserId } from "./user_context.js";

function getOptionOrNull(name: OptionNames): string | null {
    const userId = getCurrentUserId();
    
    if (becca.loaded) {
        const option = becca.getOptionForUser(name, userId);
        return option ? option.value : null;
    } else {
        // e.g. in initial sync becca is not loaded because DB is not initialized
        try {
            let row: OptionRow | null;
            
            if (userId) {
                // Try user-specific first, then fall back to global
                row = getSql().getRow<OptionRow>("SELECT * FROM options WHERE name = ? AND userId = ?", [name, userId]);
                if (!row) {
                    row = getSql().getRow<OptionRow>("SELECT * FROM options WHERE name = ? AND (userId IS NULL OR userId = '')", [name]);
                }
            } else {
                row = getSql().getRow<OptionRow>("SELECT * FROM options WHERE name = ?", [name]);
            }
            
            return row ? row.value : null;
        } catch (e: unknown) {
            // DB is not initialized.
            return null;
        }
    }

    return null;
}

function getOption(name: OptionNames) {
    const val = getOptionOrNull(name);

    if (val === null) {
        throw new Error(`Option '${name}' doesn't exist`);
    }

    return val;
}

function getOptionInt(name: FilterOptionsByType<number>, defaultValue?: number): number {
    const val = getOption(name);

    const intVal = parseInt(val);

    if (isNaN(intVal)) {
        if (defaultValue === undefined) {
            throw new Error(`Could not parse '${val}' into integer for option '${name}'`);
        } else {
            return defaultValue;
        }
    }

    return intVal;
}

function getOptionBool(name: FilterOptionsByType<boolean>): boolean {
    const val = getOption(name);

    if (typeof val !== "string" || !["true", "false"].includes(val)) {
        throw new Error(`Could not parse '${val}' into boolean for option '${name}'`);
    }

    return val === "true";
}

function setOption<T extends OptionNames>(name: T, value: string | OptionDefinitions[T]) {
    const userId = getCurrentUserId();
    const existingOption = userId 
        ? becca.allOptionsList.find(opt => opt.name === name && opt.userId === userId)
        : becca.getOption(name);

    if (existingOption) {
        existingOption.value = value as string;
        existingOption.save();
    } else {
        createOption(name, value, false);
    }
}

/**
 * Creates a new option in the database, with the given name, value and whether it should be synced.
 *
 * @param name the name of the option to be created.
 * @param value the value of the option, as a string. It can then be interpreted as other types such as a number of boolean.
 * @param isSynced `true` if the value should be synced across multiple instances (e.g. locale) or `false` if it should be local-only (e.g. theme).
 */
function createOption<T extends OptionNames>(name: T, value: string | OptionDefinitions[T], isSynced: boolean) {
    const userId = getCurrentUserId();
    
    new BOption({
        name: name,
        value: value as string,
        isSynced: isSynced,
        userId: userId || undefined
    }).save();
}

function getOptions() {
    const userId = getCurrentUserId();
    
    if (!userId) {
        return Object.values(becca.options);
    }
    
    // Return only options visible to current user (user-specific + global)
    const seen = new Set<string>();
    const result: BOption[] = [];
    
    for (const opt of becca.allOptionsList) {
        if (!seen.has(opt.name)) {
            seen.add(opt.name);
            result.push(becca.getOptionForUser(opt.name, userId) || opt);
        }
    }
    
    return result;
}

function getOptionMap() {
    const userId = getCurrentUserId();
    const map: Record<string, string> = {};

    if (!userId) {
        // No user context - return all global options
        for (const option of Object.values(becca.options)) {
            map[option.name] = option.value;
        }
    } else {
        // User-scoped: iterate all options, prefer user-specific over global
        const seen = new Set<string>();
        
        for (const option of becca.allOptionsList) {
            if (!seen.has(option.name)) {
                seen.add(option.name);
                const scopedOption = becca.getOptionForUser(option.name, userId);
                map[option.name] = scopedOption ? scopedOption.value : option.value;
            }
        }
    }

    return map as OptionMap;
}

export default {
    getOption,
    getOptionInt,
    getOptionBool,
    setOption,
    createOption,
    getOptions,
    getOptionMap,
    getOptionOrNull
};