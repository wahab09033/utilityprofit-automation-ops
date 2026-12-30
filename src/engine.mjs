export const PM_INTEGRATIONS = [
  "AppFolio",
  "Buildium",
  "RentVine",
  "RentManager",
  "Propertyware",
  "Entrata"
];

export const TRACES = [
  {
    id: "RUN-98412",
    provider: "Duke Energy (Electricity)",
    pm: "AppFolio",
    tenant: "Jordan Ellis (#322 Phoenix, AZ)",
    category: "DOM_DRIFT",
    statusLabel: "DOM SELECTOR DRIFT",
    duration: "14.2s",
    stepFailed: "Step 4/6: Confirm Service Start Date",
    rootCause: "Duke Energy deployed a React form update replacing #btn-start-service with [data-testid='confirm-movein-submit'].",
    steps: [
      "Step 1: Address lookup (16 Washburn #322) -> OK (1.1s)",
      "Step 2: Select residential electric plan -> OK (2.4s)",
      "Step 3: Fill move-in date 10/01/2026 -> OK (1.8s)",
      "Step 4: Click #btn-start-service -> FAILED (Timeout 8000ms: selector not found)"
    ],
    fixPatch: `- await page.locator('#btn-start-service').click();\n+ await page.getByRole('button', { name: /confirm move-in|start service/i }).click();\n+ await page.waitForSelector('[data-testid="account-number-badge"]', { timeout: 10000 });`
  },
  {
    id: "RUN-98409",
    provider: "AT&T Fiber (Internet)",
    pm: "RentVine",
    tenant: "Devon Brooks (#812 Austin, TX)",
    category: "DOM_DRIFT",
    statusLabel: "DOM SELECTOR DRIFT",
    duration: "11.8s",
    stepFailed: "Step 3/5: Promo Modal Dismissal",
    rootCause: "New seasonal router-bundle upsell modal intercepted click on the checkout button.",
    steps: [
      "Step 1: Fiber availability check -> OK (1.9s)",
      "Step 2: Select 500 Mbps self-install -> OK (2.2s)",
      "Step 3: Click Continue to Installation -> BLOCKED by .upsell-modal-overlay"
    ],
    fixPatch: `+ const upsellClose = page.locator('[data-testid="decline-bundle-upsell"]');\n+ if (await upsellClose.isVisible({ timeout: 2500 })) await upsellClose.click();\n  await page.getByRole('button', { name: /continue/i }).click();`
  },
  {
    id: "RUN-98405",
    provider: "Austin Water (Water/Trash)",
    pm: "Buildium",
    tenant: "Carlos Mendez (#209 Austin, TX)",
    category: "API_TIMEOUT",
    statusLabel: "PORTAL API TIMEOUT",
    duration: "31.0s",
    stepFailed: "Step 5/5: Confirmation Receipt Fetch",
    rootCause: "Municipal portal returned HTTP 504 after form POST. Idempotency lock prevented blind retry and polled account status endpoint instead.",
    steps: [
      "Step 1-4: Lease & ID details submitted -> OK",
      "Step 5: POST /api/start-water -> HTTP 504 Gateway Timeout (30s)",
      "Guard: Idempotency key locked; queued read-only status verification before any retry"
    ],
    fixPatch: `// No duplicate POST allowed when idempotency state == SUBMITTED_UNKNOWN\nconst status = await pollPortalAccountByAddress(moveIn.address, moveIn.startDate);\nif (status.accountNumber) return markVerified(moveIn.id, status.accountNumber);`
  },
  {
    id: "RUN-98401",
    provider: "CenterPoint Energy (Gas)",
    pm: "Buildium",
    tenant: "Maya Lin (#104B Houston, TX)",
    category: "VERIFIED",
    statusLabel: "VERIFIED SETUP",
    duration: "8.4s",
    stepFailed: "None (All 5 steps passed)",
    rootCause: "Account CP-90481-7721 verified and confirmation PDF synced to Buildium.",
    steps: [
      "Step 1-4: Service transfer completed -> OK (6.1s)",
      "Step 5: Pulled verified account #CP-90481-7721 + PDF -> OK (2.3s)",
      "Sync: Pushed status webhook to Buildium PM dashboard"
    ],
    fixPatch: `// Clean run. Verified account CP-90481-7721 synced to Buildium in 8.4s.`
  }
];

export const PM_SYNC_ROWS = [
  {
    tenant: "Jordan Ellis (#322)",
    pm: "AppFolio",
    provider: "Duke Energy (Electricity)",
    accountNumber: "25558-2585723",
    proofFile: "proof-of-purchase.pdf",
    status: "VERIFIED"
  },
  {
    tenant: "Maya Lin (#104B)",
    pm: "Buildium",
    provider: "CenterPoint Energy (Gas)",
    accountNumber: "CP-90481-7721",
    proofFile: "centerpoint-conf.pdf",
    status: "VERIFIED"
  },
  {
    tenant: "Devon Brooks (#812)",
    pm: "RentVine",
    provider: "AT&T Fiber (Internet)",
    accountNumber: "Pending retry lock",
    proofFile: "Awaiting PDF",
    status: "DOM DRIFT"
  }
];

export function hasPrototypePollutionKey(obj) {
  if (!obj || typeof obj !== "object") return false;
  for (const key of Object.keys(obj)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return true;
    }
    if (typeof obj[key] === "object" && obj[key] !== null) {
      if (hasPrototypePollutionKey(obj[key])) return true;
    }
  }
  return false;
}

export function filterTraces(category = "ALL") {
  const safe = typeof category === "string" ? category.trim().toUpperCase() : "ALL";
  const items = TRACES.filter((t) => safe === "ALL" || t.category === safe);
  return {
    metrics: {
      pmIntegrations: PM_INTEGRATIONS.length,
      completionRatePct: 94.8,
      runs24h: 1420,
      selectorDriftAlerts: TRACES.filter((t) => t.category === "DOM_DRIFT").length,
      duplicateOrdersBlocked: 19,
      meanRecovery: "3m 40s"
    },
    items
  };
}

export function createIdempotencyStore() {
  const locks = new Map();

  return {
    dispatch(key) {
      if (typeof key !== "string" || !/^[a-zA-Z0-9_\-]{8,96}$/.test(key)) {
        throw new Error("Invalid idempotency key format.");
      }

      if (locks.has(key)) {
        const existing = locks.get(key);
        existing.blockedRetries += 1;
        return {
          status: 409,
          state: "BLOCKED_DUPLICATE",
          key,
          blockedRetries: existing.blockedRetries,
          message: `HTTP 409 Conflict: Duplicate POST blocked by key ${key}. Routed to read-only account verification instead of creating a second Duke Energy order.`
        };
      }

      locks.set(key, {
        state: "SUBMITTED_UNKNOWN",
        createdAt: new Date().toISOString(),
        blockedRetries: 0
      });

      return {
        status: 202,
        state: "LOCKED",
        key,
        blockedRetries: 0,
        message: `Lock acquired for ${key}. Simulated Duke Energy HTTP 504 timeout -> transitioned to SUBMITTED_UNKNOWN so blind retries cannot double-order.`
      };
    },
    reset(key) {
      if (key) {
        locks.delete(key);
      } else {
        locks.clear();
      }
      return { status: 200, state: "IDLE", message: "Idempotency lock cleared for fresh simulation." };
    }
  };
}
