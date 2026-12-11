import { cookies } from "next/headers";
import { getTranslations, type Language } from "@/lib/i18n";
import RecoverForm from "@/components/RecoverForm";

export default async function RecoverPage() {
    const cookieStore = await cookies();
    const lang = (cookieStore.get("lang")?.value ?? "en") as Language;
    const t = getTranslations(lang);

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
            <main className="w-full max-w-sm bg-white rounded-2xl shadow-xl overflow-hidden">
                <div className="bg-blue-600 p-6 text-center">
                    <h1 className="text-xl font-bold text-white mb-2">{t.recover.title}</h1>
                    <p className="text-blue-100 text-sm">{t.recover.subtitle}</p>
                </div>

                <div className="p-6">
                    <RecoverForm t={t} />
                </div>
            </main>
        </div>
    );
}
