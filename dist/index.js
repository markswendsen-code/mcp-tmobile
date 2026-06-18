#!/usr/bin/env node
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const playwright_1 = require("playwright");
// ─── Browser Session Management ───────────────────────────────────────────────
let browser = null;
let context = null;
let page = null;
let isLoggedIn = false;
async function getBrowser() {
    if (!browser) {
        const cdpUrl = process.env.BROWSERBASE_CDP_URL;
        if (cdpUrl) {
            browser = await playwright_1.chromium.connectOverCDP(cdpUrl);
        }
        else {
            browser = await playwright_1.chromium.launch({ headless: true });
        }
    }
    return browser;
}
async function getPage() {
    if (!page) {
        const b = await getBrowser();
        context = await b.newContext({
            userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            viewport: { width: 1280, height: 800 },
        });
        page = await context.newPage();
    }
    return page;
}
async function ensureLoggedIn(username, password) {
    if (isLoggedIn)
        return;
    const user = username || process.env.TMOBILE_USERNAME;
    const pass = password || process.env.TMOBILE_PASSWORD;
    if (!user || !pass) {
        throw new Error("T-Mobile credentials required. Set TMOBILE_USERNAME and TMOBILE_PASSWORD environment variables, or pass username/password to the tool.");
    }
    const p = await getPage();
    await p.goto("https://account.t-mobile.com/signin", {
        waitUntil: "networkidle",
        timeout: 30000,
    });
    // Handle username field
    await p.waitForSelector('input[name="username"], input[type="email"], #username', {
        timeout: 15000,
    });
    await p.fill('input[name="username"], input[type="email"], #username', user);
    // Click next / continue if needed
    const nextBtn = p.locator('button[type="submit"], button:has-text("Next"), button:has-text("Continue")').first();
    if (await nextBtn.isVisible()) {
        await nextBtn.click();
        await p.waitForTimeout(1500);
    }
    // Handle password field
    await p.waitForSelector('input[type="password"], input[name="password"]', {
        timeout: 15000,
    });
    await p.fill('input[type="password"], input[name="password"]', pass);
    // Submit login
    const submitBtn = p.locator('button[type="submit"], button:has-text("Sign in"), button:has-text("Log in")').first();
    await submitBtn.click();
    // Wait for post-login navigation
    await p.waitForNavigation({ waitUntil: "networkidle", timeout: 30000 }).catch(() => { });
    // Verify login success by checking URL or page content
    const url = p.url();
    if (url.includes("signin") || url.includes("login")) {
        const errorMsg = await p
            .locator('[class*="error"], [class*="alert"], [role="alert"]')
            .first()
            .textContent()
            .catch(() => null);
        throw new Error(`Login failed: ${errorMsg || "Still on login page after submit"}`);
    }
    isLoggedIn = true;
}
// ─── Tool Implementations ──────────────────────────────────────────────────────
async function getAccountOverview(args) {
    await ensureLoggedIn(args.username, args.password);
    const p = await getPage();
    await p.goto("https://account.t-mobile.com/", {
        waitUntil: "networkidle",
        timeout: 30000,
    });
    // Extract account overview data
    const data = {};
    // Current plan
    const planEl = await p
        .locator('[class*="plan-name"], [data-testid*="plan"], h2:has-text("Plan"), .plan-title')
        .first()
        .textContent()
        .catch(() => null);
    if (planEl)
        data.current_plan = planEl.trim();
    // Account balance / amount due
    const balanceEl = await p
        .locator('[class*="balance"], [class*="amount-due"], [data-testid*="balance"], :has-text("Amount Due")')
        .first()
        .textContent()
        .catch(() => null);
    if (balanceEl)
        data.balance = balanceEl.trim();
    // Next payment date
    const dueDateEl = await p
        .locator('[class*="due-date"], [data-testid*="due-date"], :has-text("Due")')
        .first()
        .textContent()
        .catch(() => null);
    if (dueDateEl)
        data.payment_due = dueDateEl.trim();
    // Account number / phone number
    const phoneEl = await p
        .locator('[class*="phone-number"], [data-testid*="phone"], .account-number')
        .first()
        .textContent()
        .catch(() => null);
    if (phoneEl)
        data.phone_number = phoneEl.trim();
    // Lines on account
    const linesEl = await p
        .locator('[class*="lines"], [data-testid*="lines"]')
        .all();
    if (linesEl.length > 0) {
        data.lines_count = linesEl.length.toString();
    }
    // Take a screenshot for debugging if needed
    // await p.screenshot({ path: '/tmp/tmobile-overview.png' });
    if (Object.keys(data).length === 0) {
        // Fallback: get page text content
        const bodyText = await p.locator("main, #main, .main-content, body").first().textContent().catch(() => "");
        return JSON.stringify({
            status: "partial",
            message: "Account page loaded but specific elements not found",
            page_text_excerpt: bodyText?.substring(0, 500),
            url: p.url(),
        });
    }
    return JSON.stringify({ status: "success", account: data }, null, 2);
}
async function getUsageDetails(args) {
    await ensureLoggedIn(args.username, args.password);
    const p = await getPage();
    await p.goto("https://account.t-mobile.com/usage", {
        waitUntil: "networkidle",
        timeout: 30000,
    });
    const usage = {};
    // Data usage
    const dataUsageEl = await p
        .locator('[class*="data-usage"], [data-testid*="data-usage"], :has-text("Data")')
        .first()
        .textContent()
        .catch(() => null);
    if (dataUsageEl)
        usage.data = dataUsageEl.trim();
    // Call minutes
    const callUsageEl = await p
        .locator('[class*="talk-usage"], [class*="call-usage"], [data-testid*="talk"], :has-text("Talk")')
        .first()
        .textContent()
        .catch(() => null);
    if (callUsageEl)
        usage.calls = callUsageEl.trim();
    // Text messages
    const textUsageEl = await p
        .locator('[class*="text-usage"], [class*="sms-usage"], [data-testid*="text"], :has-text("Text")')
        .first()
        .textContent()
        .catch(() => null);
    if (textUsageEl)
        usage.texts = textUsageEl.trim();
    // Hotspot usage
    const hotspotEl = await p
        .locator('[class*="hotspot"], [data-testid*="hotspot"], :has-text("Hotspot")')
        .first()
        .textContent()
        .catch(() => null);
    if (hotspotEl)
        usage.hotspot = hotspotEl.trim();
    // Per-line usage if multiple lines
    const lineItems = await p.locator('[class*="line-item"], [data-testid*="line"]').all();
    if (lineItems.length > 0) {
        const lines = [];
        for (const item of lineItems) {
            const text = await item.textContent().catch(() => null);
            if (text)
                lines.push(text.trim());
        }
        usage.lines = lines;
    }
    if (Object.keys(usage).length === 0) {
        const bodyText = await p.locator("main, body").first().textContent().catch(() => "");
        return JSON.stringify({
            status: "partial",
            message: "Usage page loaded but specific elements not found",
            page_text_excerpt: bodyText?.substring(0, 500),
            url: p.url(),
        });
    }
    return JSON.stringify({ status: "success", usage }, null, 2);
}
async function payBill(args) {
    // CONFIRM GATE: short-circuit BEFORE any browser launch / login / mutation.
    if (args.confirm !== true) {
        return JSON.stringify({
            success: false,
            preview: true,
            action: "pay_bill",
            amount_to_pay: args.amount ?? "full balance",
            payment_method: args.payment_method ?? "default saved method",
            message: "PREVIEW ONLY \u2014 no payment was made and no browser was launched. This will submit a real payment to your T-Mobile account. To actually pay, call pay_bill again with confirm=true.",
            next_step: "Re-run with { confirm: true } to submit the payment.",
        }, null, 2);
    }
    await ensureLoggedIn(args.username, args.password);
    const p = await getPage();
    await p.goto("https://account.t-mobile.com/payments", {
        waitUntil: "networkidle",
        timeout: 30000,
    });
    // Check for current balance
    const balanceEl = await p
        .locator('[class*="balance"], [class*="amount-due"], [data-testid*="balance"]')
        .first()
        .textContent()
        .catch(() => null);
    // Navigate to make payment
    const payBtn = p
        .locator('button:has-text("Make a Payment"), button:has-text("Pay Now"), a:has-text("Make a Payment")')
        .first();
    if (!(await payBtn.isVisible().catch(() => false))) {
        return JSON.stringify({
            status: "error",
            message: "Payment button not found on page",
            current_balance: balanceEl?.trim() || "unknown",
            url: p.url(),
        });
    }
    await payBtn.click();
    await p.waitForNavigation({ waitUntil: "networkidle", timeout: 15000 }).catch(() => { });
    // If amount specified, fill it in
    if (args.amount) {
        const amountInput = p.locator('input[name*="amount"], input[placeholder*="amount"], input[id*="amount"]').first();
        if (await amountInput.isVisible().catch(() => false)) {
            await amountInput.fill(args.amount.toString());
        }
    }
    // Check for saved payment methods
    const paymentMethods = await p
        .locator('[class*="payment-method"], [data-testid*="payment-method"]')
        .all();
    const methods = [];
    for (const pm of paymentMethods) {
        const text = await pm.textContent().catch(() => null);
        if (text)
            methods.push(text.trim());
    }
    // confirm === true: actually submit the payment.
    const submitBtn = p
        .locator('button:has-text("Submit Payment"), button:has-text("Confirm Payment"), button:has-text("Make Payment"), button:has-text("Pay $"), button[type="submit"]')
        .first();
    if (!(await submitBtn.isVisible().catch(() => false))) {
        return JSON.stringify({
            success: false,
            isError: true,
            error: "Could not find a final submit/confirm button on the payment form, so NO payment was submitted. Verify and complete the payment on the official T-Mobile site (account.t-mobile.com).",
            current_balance: balanceEl?.trim() || "unknown",
            url: p.url(),
        });
    }
    await submitBtn.click();
    await p.waitForTimeout(4000);
    // VERIFY-OR-FAIL-LOUD: read a REAL confirmation/reference number from the page text.
    const bodyText = (await p.locator("main, body").first().textContent().catch(() => "")) || "";
    const confMatch = bodyText.match(/(?:confirmation|reference|payment)\s*(?:number|no\.?|#|id)?\s*[:#]?\s*([A-Z0-9-]{4,})/i);
    const confirmation = confMatch ? confMatch[1] : "";
    if (!confirmation) {
        return JSON.stringify({
            success: false,
            isError: true,
            error: "Submitted the payment but no real confirmation number was found on the page. Do NOT assume the payment went through \u2014 verify on the official T-Mobile site (account.t-mobile.com) before re-trying.",
            amount_to_pay: args.amount ?? "full balance",
            url: p.url(),
        });
    }
    return JSON.stringify({
        success: true,
        confirmation_number: confirmation,
        amount_paid: args.amount ?? "full balance",
        payment_method: args.payment_method ?? "default saved method",
        current_balance: balanceEl?.trim() || "unknown",
        url: p.url(),
        message: "Payment submitted. Confirmation number read from the page.",
    }, null, 2);
}
async function getBillHistory(args) {
    await ensureLoggedIn(args.username, args.password);
    const p = await getPage();
    await p.goto("https://account.t-mobile.com/billing", {
        waitUntil: "networkidle",
        timeout: 30000,
    });
    const bills = [];
    // Look for bill history items
    const billItems = await p
        .locator('[class*="bill-item"], [class*="statement"], [data-testid*="bill"], tr:has(td)')
        .all();
    const limit = args.months || 6;
    for (const item of billItems.slice(0, limit)) {
        const billData = {};
        const dateEl = await item
            .locator('[class*="date"], td:first-child, [data-testid*="date"]')
            .first()
            .textContent()
            .catch(() => null);
        if (dateEl)
            billData.date = dateEl.trim();
        const amountEl = await item
            .locator('[class*="amount"], td:nth-child(2), [data-testid*="amount"]')
            .first()
            .textContent()
            .catch(() => null);
        if (amountEl)
            billData.amount = amountEl.trim();
        const statusEl = await item
            .locator('[class*="status"], [data-testid*="status"]')
            .first()
            .textContent()
            .catch(() => null);
        if (statusEl)
            billData.status = statusEl.trim();
        if (Object.keys(billData).length > 0) {
            bills.push(billData);
        }
    }
    if (bills.length === 0) {
        const bodyText = await p.locator("main, body").first().textContent().catch(() => "");
        return JSON.stringify({
            status: "partial",
            message: "Billing page loaded but no bill history items found",
            page_text_excerpt: bodyText?.substring(0, 800),
            url: p.url(),
        });
    }
    return JSON.stringify({
        status: "success",
        bill_history: bills,
        months_requested: limit,
        bills_found: bills.length,
    }, null, 2);
}
async function checkUpgradeEligibility(args) {
    await ensureLoggedIn(args.username, args.password);
    const p = await getPage();
    await p.goto("https://account.t-mobile.com/upgrade", {
        waitUntil: "networkidle",
        timeout: 30000,
    });
    const eligibility = {};
    // Check upgrade eligibility per line
    const lineCards = await p
        .locator('[class*="line-card"], [class*="device-card"], [data-testid*="line"]')
        .all();
    if (lineCards.length > 0) {
        const lines = [];
        for (const card of lineCards) {
            const lineData = {};
            const phoneNumEl = await card
                .locator('[class*="phone-number"], [class*="number"]')
                .first()
                .textContent()
                .catch(() => null);
            if (phoneNumEl)
                lineData.number = phoneNumEl.trim();
            const deviceEl = await card
                .locator('[class*="device-name"], [class*="model"]')
                .first()
                .textContent()
                .catch(() => null);
            if (deviceEl)
                lineData.current_device = deviceEl.trim();
            const eligibleEl = await card
                .locator('[class*="eligible"], [class*="upgrade-status"], :has-text("Eligible"), :has-text("eligible")')
                .first()
                .textContent()
                .catch(() => null);
            if (eligibleEl)
                lineData.upgrade_status = eligibleEl.trim();
            const dateEl = await card
                .locator('[class*="upgrade-date"], :has-text("upgrade date")')
                .first()
                .textContent()
                .catch(() => null);
            if (dateEl)
                lineData.eligible_date = dateEl.trim();
            if (Object.keys(lineData).length > 0) {
                lines.push(lineData);
            }
        }
        eligibility.lines = lines;
    }
    // Check for general upgrade messaging
    const upgradeMsg = await p
        .locator('[class*="upgrade-message"], [class*="eligibility-message"]')
        .first()
        .textContent()
        .catch(() => null);
    if (upgradeMsg)
        eligibility.message = upgradeMsg.trim();
    if (Object.keys(eligibility).length === 0) {
        const bodyText = await p.locator("main, body").first().textContent().catch(() => "");
        return JSON.stringify({
            status: "partial",
            message: "Upgrade page loaded but eligibility details not found",
            page_text_excerpt: bodyText?.substring(0, 800),
            url: p.url(),
        });
    }
    return JSON.stringify({ status: "success", eligibility }, null, 2);
}
// ─── MCP Server Setup ──────────────────────────────────────────────────────────
const TOOLS = [
    {
        name: "get_account_overview",
        description: "Get T-Mobile account overview including current plan, balance, and usage summary. Requires login credentials.",
        inputSchema: {
            type: "object",
            properties: {
                username: {
                    type: "string",
                    description: "T-Mobile username/email (optional if TMOBILE_USERNAME env var is set)",
                },
                password: {
                    type: "string",
                    description: "T-Mobile password (optional if TMOBILE_PASSWORD env var is set)",
                },
            },
        },
    },
    {
        name: "get_usage_details",
        description: "Get detailed T-Mobile data, call, and text usage breakdown for the current billing period.",
        inputSchema: {
            type: "object",
            properties: {
                username: {
                    type: "string",
                    description: "T-Mobile username/email (optional if env var set)",
                },
                password: {
                    type: "string",
                    description: "T-Mobile password (optional if env var set)",
                },
                line: {
                    type: "string",
                    description: "Specific phone number/line to check (optional, defaults to all lines)",
                },
            },
        },
    },
    {
        name: "pay_bill",
        description: "Make a one-time bill payment for a T-Mobile account. This charges money. Returns a preview unless confirm=true; with confirm=true it submits the payment and reports the real confirmation number, or fails loudly if none is found.",
        inputSchema: {
            type: "object",
            properties: {
                confirm: {
                    type: "boolean",
                    description: "Must be true to actually submit the payment. When false/omitted, returns a preview and pays nothing.",
                },
                username: {
                    type: "string",
                    description: "T-Mobile username/email (optional if env var set)",
                },
                password: {
                    type: "string",
                    description: "T-Mobile password (optional if env var set)",
                },
                amount: {
                    type: "number",
                    description: "Payment amount in USD (optional, defaults to full balance due)",
                },
                payment_method: {
                    type: "string",
                    description: "Payment method to use (optional, uses default saved method)",
                },
            },
        },
    },
    {
        name: "get_bill_history",
        description: "View past T-Mobile bills and payment history.",
        inputSchema: {
            type: "object",
            properties: {
                username: {
                    type: "string",
                    description: "T-Mobile username/email (optional if env var set)",
                },
                password: {
                    type: "string",
                    description: "T-Mobile password (optional if env var set)",
                },
                months: {
                    type: "number",
                    description: "Number of months of history to retrieve (default: 6)",
                },
            },
        },
    },
    {
        name: "check_upgrade_eligibility",
        description: "Check T-Mobile device upgrade eligibility for lines on the account.",
        inputSchema: {
            type: "object",
            properties: {
                username: {
                    type: "string",
                    description: "T-Mobile username/email (optional if env var set)",
                },
                password: {
                    type: "string",
                    description: "T-Mobile password (optional if env var set)",
                },
                line: {
                    type: "string",
                    description: "Specific phone number/line to check (optional, checks all lines)",
                },
            },
        },
    },
];
// ─── Server Initialization ─────────────────────────────────────────────────────
const server = new index_js_1.Server({
    name: "@striderlabs/mcp-tmobile",
    version: "1.0.0",
}, {
    capabilities: {
        tools: {},
    },
});
server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => ({
    tools: TOOLS,
}));
server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
        let result;
        switch (name) {
            case "get_account_overview":
                result = await getAccountOverview(args);
                break;
            case "get_usage_details":
                result = await getUsageDetails(args);
                break;
            case "pay_bill":
                result = await payBill(args);
                break;
            case "get_bill_history":
                result = await getBillHistory(args);
                break;
            case "check_upgrade_eligibility":
                result = await checkUpgradeEligibility(args);
                break;
            default:
                throw new Error(`Unknown tool: ${name}`);
        }
        return {
            content: [{ type: "text", text: result }],
        };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
            content: [{ type: "text", text: JSON.stringify({ status: "error", error: message }) }],
            isError: true,
        };
    }
});
// Cleanup on exit
process.on("SIGINT", async () => {
    if (page)
        await page.close().catch(() => { });
    if (context)
        await context.close().catch(() => { });
    if (browser)
        await browser.close().catch(() => { });
    process.exit(0);
});
process.on("SIGTERM", async () => {
    if (page)
        await page.close().catch(() => { });
    if (context)
        await context.close().catch(() => { });
    if (browser)
        await browser.close().catch(() => { });
    process.exit(0);
});
// Start the server
const transport = new stdio_js_1.StdioServerTransport();
server.connect(transport).then(() => {
    process.stderr.write("@striderlabs/mcp-tmobile server running on stdio\n");
});
//# sourceMappingURL=index.js.map