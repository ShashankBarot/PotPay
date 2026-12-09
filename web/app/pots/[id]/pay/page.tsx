"use client";

import React, { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PaySheetContent } from "@/components/PaySheetContent";
import { usePotStore } from "@/lib/pot-store";

export default function PotPayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { getPot } = usePotStore();
  const pot = getPot(id);

  if (!pot) {
    return (
      <section className="py-8 flex flex-col gap-4">
        <h1 className="page-title">Pot not found</h1>
        <Link href="/dashboard" className="btn btn-primary self-start">
          Back to dashboard
        </Link>
      </section>
    );
  }

  return (
    <section className="py-6 flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <Link href={`/pots/${pot.id}`} className="btn btn-sm btn-ghost">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to pot</span>
        </Link>
        <span className="pill">Pay sheet</span>
      </div>

      <div className="entry">
        <PaySheetContent
          pot={pot}
          onClose={() => router.push(`/pots/${pot.id}`)}
        />
      </div>
    </section>
  );
}
