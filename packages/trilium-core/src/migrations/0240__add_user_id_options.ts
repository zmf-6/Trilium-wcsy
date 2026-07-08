import { getSql } from "../services/sql/index.js";

export default function addUserIdToOptions() {
    const sql = getSql();
    
    sql.execute(/*sql*/`
        ALTER TABLE options ADD COLUMN userId TEXT DEFAULT NULL;
        
        CREATE INDEX IF NOT EXISTS IDX_options_userId ON options (userId);
    `);
    
    console.log("Migration 240: Added userId column to options table");
}