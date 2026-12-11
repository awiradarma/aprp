"use client";

import { useActionState } from "react";
import Link from "next/link";
import { recoverSessionAction, type RecoveryState } from "@/app/actions/recovery";
import type { T } from "@/lib/i18n";

export default function RecoverForm({ t }: { t: T }) {
    const initialState: RecoveryState = {};
    const [state, formAction, isPending] = useActionState(recoverSessionAction, initialState);

    const getErrorMessage = (errorKey: string): string => {
        const errors: Record<string, string> = t.faq.errors;
        return errors[errorKey] || errorKey;
    };

    return (
        <form action={formAction} className="space-y-4">
            {state?.error && (
                <div
                    role="alert"
                    className="bg-red-50 border-l-4 border-red-500 p-3 rounded-r-lg"
                >
                    <p className="text-xs font-bold text-red-700">
                        ⚠️ {getErrorMessage(state.error)}
                    </p>
                </div>
            )}

            <div>
                <label htmlFor="recoveryCode" className="block text-sm font-medium text-gray-700 mb-1">
                    {t.recover.prayerKey}
                </label>
                <input
                    type="text"
                    name="recoveryCode"
                    id="recoveryCode"
                    required
                    pattern="[a-zA-Z0-9]{12}"
                    maxLength={12}
                    autoCapitalize="none"
                    autoCorrect="off"
                    className="w-full font-mono tracking-widest text-center bg-gray-50 text-gray-800 rounded-lg border border-gray-300 px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-shadow"
                    placeholder="aBc123XyZ456"
                />
                <p className="text-[10px] text-center text-gray-400 mt-2 font-medium">
                    Note: Recovery keys are case-sensitive.
                </p>
            </div>

            <button
                type="submit"
                disabled={isPending}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold flex justify-center py-3 px-4 rounded-lg transition-colors shadow-sm disabled:opacity-60"
            >
                {isPending ? t.prayer.saving : t.recover.button}
            </button>

            <div className="text-center mt-4 border-t pt-4 space-y-2">
                <Link href="/" className="block text-sm text-blue-600 hover:underline">
                    {t.recover.backHome}
                </Link>
                <Link href="/faq" className="block text-xs text-gray-400 hover:text-blue-500">
                    {t.recover.howAnonymity}
                </Link>
            </div>
        </form>
    );
}
