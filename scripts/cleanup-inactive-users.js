/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * cleanup-inactive-users.js
 *
 * Deletes anonymous user stubs from Firestore that:
 *   1. Have not visited in more than DAYS_INACTIVE days
 *   2. Have zero prayer requests and zero intercessions attached to them
 *
 * Usage:
 *   node --env-file=.env.local scripts/cleanup-inactive-users.js
 *   node --env-file=.env.local scripts/cleanup-inactive-users.js --days 180
 *   node --env-file=.env.local scripts/cleanup-inactive-users.js --dry-run
 */

const { initializeApp, cert, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

// --- Config ---
const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const daysArg = args.find((a) => a.startsWith("--days"));
const parsedDays = daysArg ? parseInt(daysArg.split("=")[1] || args[args.indexOf(daysArg) + 1], 10) : 365;
const DAYS_INACTIVE = Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 365;

const cutoff = new Date();
cutoff.setDate(cutoff.getDate() - DAYS_INACTIVE);

// --- Firebase Init ---
const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
if (!projectId || !process.env.FIREBASE_CLIENT_EMAIL || !process.env.FIREBASE_PRIVATE_KEY) {
    console.error("Missing Firebase Admin credentials. Run with: node --env-file=.env.local scripts/cleanup-inactive-users.js");
    process.exit(1);
}

if (!getApps().length) {
    initializeApp({
        credential: cert({
            projectId,
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
        }),
    });
}

const db = getFirestore();

async function main() {
    console.log(`\n🔍 Looking for user stubs inactive since: ${cutoff.toDateString()}`);
    console.log(`   Mode: ${DRY_RUN ? "DRY RUN (no deletions)" : "LIVE"}\n`);

    const usersSnapshot = await db
        .collection("users")
        .where("lastSeenAt", "<", cutoff)
        .get();

    if (usersSnapshot.empty) {
        console.log("✅ No inactive users found. Nothing to clean up.");
        return;
    }

    console.log(`Found ${usersSnapshot.size} user(s) inactive for >${DAYS_INACTIVE} days.\n`);

    let deleted = 0;
    let skipped = 0;

    for (const userDoc of usersSnapshot.docs) {
        const userId = userDoc.id;
        const data = userDoc.data();
        const lastSeen = data.lastSeenAt?.toDate?.()?.toDateString() ?? "unknown";

        const [prayersSnapshot, intercessionSnapshot] = await Promise.all([
            db.collection("prayers").where("requesterId", "==", userId).limit(1).get(),
            db.collection("user_intercessions").where("userId", "==", userId).limit(1).get(),
        ]);

        if (!prayersSnapshot.empty || !intercessionSnapshot.empty) {
            console.log(`  ⏭️  Skipping ${userId} (last seen: ${lastSeen}) — has prayer activity.`);
            skipped++;
            continue;
        }

        console.log(`  🗑️  ${DRY_RUN ? "[DRY RUN] Would delete" : "Deleting"} ${userId} (last seen: ${lastSeen})`);

        if (!DRY_RUN) {
            await db.collection("users").doc(userId).delete();
        }
        deleted++;
    }

    console.log(`\n--- Summary ---`);
    console.log(`  ${DRY_RUN ? "Would delete" : "Deleted"}:  ${deleted} stub(s)`);
    console.log(`  Skipped: ${skipped} stub(s) (have prayer data)`);
    if (DRY_RUN) {
        console.log(`\n  Run without --dry-run to apply deletions.`);
    }
    console.log();
}

main().catch((err) => {
    console.error("Error during cleanup:", err);
    process.exit(1);
});
