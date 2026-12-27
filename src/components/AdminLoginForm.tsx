"use client";

import { useActionState } from "react";
import { loginAdminAction, type AdminLoginState } from "@/app/actions/admin";

export default function AdminLoginForm() {
    const initialState: AdminLoginState = {};
    const [state, formAction, isPending] = useActionState(loginAdminAction, initialState);

    return (
        <form action={formAction} className="space-y-4">
            {state?.error && (
                <div
                    role="alert"
                    className="bg-red-50 border-l-4 border-red-500 p-3 rounded-r-lg"
                >
                    <p className="text-xs font-bold text-red-700">{state.error}</p>
                </div>
            )}

            <div>
                <label htmlFor="admin-key" className="block text-sm font-medium text-gray-700 mb-1">
                    Admin Key
                </label>
                <input
                    id="admin-key"
                    name="key"
                    type="password"
                    autoComplete="current-password"
                    required
                    className="w-full bg-gray-50 text-gray-900 rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-shadow"
                    placeholder="Enter admin key"
                />
            </div>

            <button
                type="submit"
                disabled={isPending}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl text-sm transition-colors shadow-sm disabled:opacity-60"
            >
                {isPending ? "Signing in..." : "Sign In"}
            </button>
        </form>
    );
}
