import { cookies } from "next/headers";
import { adminDb } from "@/lib/firebase/server";
import { getOrCreateRecoveryCode } from "../actions/recovery";
import Link from "next/link";
import { getTranslations, type Language } from "@/lib/i18n";
import PushNotificationConsent from "@/components/PushNotificationConsent";
import { getStubUserId } from "@/lib/session";
import { calculatePrayerInsights } from "@/lib/insights";
import { isPrayerAnswered, type IntercessionDoc, type PrayerDoc, type PrayerWithId } from "@/lib/types";

export default async function DashboardPage(props: { searchParams: Promise<{ tag?: string }> }) {
    const searchParams = await props.searchParams;
    const activeTag = searchParams.tag;

    const cookieStore = await cookies();
    const uuid = await getStubUserId();
    const lang = (cookieStore.get("lang")?.value ?? "en") as Language;
    const t = getTranslations(lang);

    if (!uuid) return <div className="p-8 text-center text-red-500">Not authenticated.</div>;

    const [recoveryCode, prayersQuery, intercessionsQuery] = await Promise.all([
        getOrCreateRecoveryCode(),
        adminDb.collection("prayers").where("requesterId", "==", uuid).get(),
        adminDb.collection("user_intercessions").where("userId", "==", uuid).get(),
    ]);

    const allSubmittedPrayers: PrayerWithId[] = prayersQuery.docs.map((doc) => ({
        id: doc.id,
        ...(doc.data() as unknown as PrayerDoc),
    }));

    // Compute insights across ALL of the user's prayers (not distorted by active tag filter)
    const insights = calculatePrayerInsights(allSubmittedPrayers);

    // Extract all unique tags
    const allTags = Array.from(new Set(allSubmittedPrayers.flatMap((p) => p.tags || []))).sort();

    const submittedPrayers = activeTag
        ? allSubmittedPrayers.filter((p) => p.tags?.includes(activeTag))
        : allSubmittedPrayers;

    // Batch-fetch interceded prayers to avoid N+1 queries and enforce privacy on private prayers
    const intercessionPrayerIds = Array.from(
        new Set(
            intercessionsQuery.docs
                .map((doc) => (doc.data() as unknown as Partial<IntercessionDoc>)?.prayerId)
                .filter((id): id is string => Boolean(id))
        )
    );

    const intercededPrayers: PrayerWithId[] = [];
    if (intercessionPrayerIds.length > 0) {
        const prayerRefs = intercessionPrayerIds.map((id) => adminDb.collection("prayers").doc(id));
        const prayerDocs = await adminDb.getAll(...prayerRefs);
        for (const prayerDoc of prayerDocs) {
            if (!prayerDoc.exists) continue;
            const data = prayerDoc.data() as unknown as PrayerDoc;
            // Privacy guard: never leak private/shadowed prayer text to non-owners
            if (data.visibility === "private" && data.requesterId !== uuid) {
                continue;
            }
            intercededPrayers.push({ id: prayerDoc.id, ...data });
        }
    }

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col items-center py-10 px-4">
            <main className="w-full max-w-4xl space-y-8">
                <header className="flex justify-between items-center text-center">
                    <h1 className="text-3xl font-bold text-gray-900">{t.dashboard.title}</h1>
                    <div className="flex gap-3">
                        <Link href="/discover" className="text-blue-600 hover:text-blue-800 font-medium text-sm">{t.nav.discover}</Link>
                        <Link href="/" className="text-blue-600 hover:text-blue-800 font-medium text-sm">{t.nav.newRequest}</Link>
                        <Link href="/faq" className="text-gray-400 hover:text-blue-600 font-medium text-sm">{t.nav.privacyFaq}</Link>
                    </div>
                </header>

                <section className="bg-white p-6 rounded-2xl shadow-sm border border-gray-200">
                    <h2 className="text-lg font-semibold text-gray-800 mb-2">{t.dashboard.prayerKeyTitle}</h2>
                    <p className="text-sm text-gray-600 mb-4">
                        {t.dashboard.prayerKeyDesc}{" "}
                        <Link href="/faq" className="text-blue-600 hover:underline">{t.dashboard.learnAnonymity}</Link>
                    </p>
                    <div className="flex flex-col sm:flex-row gap-4 items-center">
                        <div className="flex-1 bg-blue-50 text-blue-900 border border-blue-200 p-4 rounded-xl text-center w-full">
                            {recoveryCode ? (
                                <span className="font-mono text-2xl font-bold tracking-[0.2em]">{recoveryCode}</span>
                            ) : (
                                <Link href="/recover" className="text-sm font-bold text-blue-600 hover:underline tracking-tight">
                                    Already have a key? Tap here to recover your journal
                                </Link>
                            )}
                        </div>
                        <Link href="/dashboard/export" className="whitespace-nowrap bg-gray-900 text-white px-6 py-4 rounded-xl font-bold text-sm hover:bg-gray-800 transition-colors">
                            {t.dashboard.exportJournal}
                        </Link>
                    </div>
                </section>

                <PushNotificationConsent />

                {/* Tag Filters */}
                {allTags.length > 0 && (
                    <section className="flex flex-wrap gap-2 items-center">
                        <Link
                            href="/dashboard"
                            className={`px-4 py-2 rounded-full text-xs font-bold border transition-all ${!activeTag ? "bg-blue-600 text-white border-blue-600 shadow-md" : "bg-white text-gray-400 border-gray-100 hover:border-blue-200"}`}
                        >
                            All
                        </Link>
                        {allTags.map((tag) => (
                            <Link
                                key={tag}
                                href={`/dashboard?tag=${encodeURIComponent(tag)}`}
                                className={`px-4 py-2 rounded-full text-xs font-bold border transition-all ${activeTag === tag ? "bg-blue-600 text-white border-blue-600 shadow-md" : "bg-white text-gray-400 border-gray-100 hover:border-blue-200"}`}
                            >
                                #{tag}
                            </Link>
                        ))}
                    </section>
                )}

                {/* Prayer Insights Section */}
                <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm flex flex-col items-center text-center">
                        <span className="text-2xl mb-1">✅</span>
                        <span className="text-2xl font-black text-gray-900">
                            {insights.answeredRate}%
                        </span>
                        <span className="text-[10px] uppercase tracking-widest font-bold text-gray-400 mt-1">{t.dashboard.answeredRate}</span>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm flex flex-col items-center text-center">
                        <span className="text-2xl mb-1">🌍</span>
                        <span className="text-2xl font-black text-blue-600">
                            {insights.totalPrayedCount}
                        </span>
                        <span className="text-[10px] uppercase tracking-widest font-bold text-gray-400 mt-1">{t.dashboard.prayerImpact}</span>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm flex flex-col items-center text-center">
                        <span className="text-2xl mb-1">🔥</span>
                        <span className="text-2xl font-black text-orange-500">
                            {insights.consistencyStreak}
                        </span>
                        <span className="text-[10px] uppercase tracking-widest font-bold text-gray-400 mt-1">{t.dashboard.consistencyStreak}</span>
                    </div>
                </section>

                <div className="grid md:grid-cols-2 gap-8">
                    <section className="space-y-4">
                        <h2 className="text-xl font-bold text-gray-900 border-b pb-2">{t.dashboard.yourRequests}</h2>
                        {submittedPrayers.length === 0 ? (
                            <p className="text-sm text-gray-500 italic">{t.dashboard.noRequests}</p>
                        ) : (
                            <div className="space-y-4">
                                {submittedPrayers.map((p) => (
                                    <div key={p.id} className="bg-white p-5 rounded-[1.5rem] shadow-sm border border-gray-100 space-y-4 relative overflow-hidden">
                                        {isPrayerAnswered(p) && (
                                            <div className="absolute top-0 right-0 bg-green-500 text-white text-[10px] font-black px-3 py-1 rounded-bl-xl uppercase tracking-widest shadow-sm">
                                                {t.prayer.prayerAnswered.split("!")[0]}
                                            </div>
                                        )}
                                        <p className="text-gray-800 italic leading-relaxed pt-2">&quot;{p.text.length > 200 ? p.text.slice(0, 200) + "..." : p.text}&quot;</p>

                                        {p.tags && p.tags.length > 0 && (
                                            <div className="flex flex-wrap gap-2">
                                                {p.tags.map((tag) => (
                                                    <span key={tag} className="bg-blue-50 text-blue-600 text-[10px] font-bold px-2 py-0.5 rounded-full border border-blue-100">
                                                        #{tag}
                                                    </span>
                                                ))}
                                            </div>
                                        )}

                                        <div className="flex justify-between items-end">
                                            <div className="flex items-center gap-2">
                                                <Link href={`/p/${p.id}`} className="text-blue-600 font-bold hover:underline text-sm uppercase tracking-wider">{t.dashboard.view} →</Link>
                                                {p.visibility && p.visibility !== "public" && (
                                                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest ${p.visibility === "private" ? "bg-purple-50 text-purple-600 border border-purple-100" : "bg-gray-50 text-gray-500 border border-gray-100"}`}>
                                                        {p.visibility === "private" ? t.home.visibilityPrivate : t.home.visibilityUnlisted}
                                                    </span>
                                                )}
                                            </div>
                                            <span className="bg-blue-50 text-blue-600 px-3 py-1 rounded-xl text-xs font-bold border border-blue-50">
                                                🙏 {p.prayedCount || 0}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    <section className="space-y-4">
                        <h2 className="text-xl font-bold text-gray-900 border-b pb-2">{t.dashboard.requestsFollowed}</h2>
                        {intercededPrayers.length === 0 ? (
                            <p className="text-sm text-gray-500 italic">{t.dashboard.noIntercessions}</p>
                        ) : (
                            <div className="space-y-4">
                                {intercededPrayers.map((p) => {
                                    const answered = isPrayerAnswered(p);
                                    return (
                                        <div key={p.id} className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                                            <p className="text-gray-800 italic mb-3">&quot;{p.text}&quot;</p>
                                            <div className="flex justify-between items-center text-xs">
                                                <Link href={`/p/${p.id}`} className="text-blue-600 font-medium hover:underline">{t.dashboard.view}</Link>
                                                <span className={`px-2 py-1 rounded-full ${answered ? "bg-emerald-100 text-emerald-800" : "bg-green-100 text-green-800"}`}>
                                                    {answered ? t.prayer.answeredPrayer : t.dashboard.active}
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                </div>
            </main>
        </div>
    );
}
