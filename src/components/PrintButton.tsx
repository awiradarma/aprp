"use client";

export default function PrintButton({ label = "Print or Save as PDF" }: { label?: string }) {
    return (
        <button
            type="button"
            onClick={() => window.print()}
            className="bg-gray-900 text-white px-8 py-3 rounded-xl font-bold hover:bg-black transition-all shadow-lg active:scale-95 cursor-pointer"
        >
            {label}
        </button>
    );
}
