require('dotenv').config();
const BoardDataService = require('./services/board-data-service');

async function checkHealth() {
    console.log("--- 🔍 Kaarthika Agency Project Health Check ---");
    
    // 1. Check .env
    if (!process.env.MONDAY_API_TOKEN) {
        console.log("❌ ERROR: MONDAY_API_TOKEN is missing in .env file.");
        return;
    }
    console.log("✅ .env file loaded.");

    // 2. Check Service Connection
    try {
        const boardId = "YOUR_TEST_BOARD_ID"; // Replace with any real board ID
        console.log("⏳ Testing connection to Monday.com API...");
        
        // Testing the new column title mapping logic
        const titles = ['Buyer', 'Summary']; 
        const mapping = await BoardDataService.getColumnIdsByTitles(boardId, titles);
        
        console.log("✅ API Connection Successful!");
        console.log("📡 Column Mapping Result:", mapping);
        console.log("\n🚀 You are ready to run: node src/server.js");
    } catch (err) {
        console.log("❌ CONNECTION FAILED:", err.message);
    }
}

checkHealth();