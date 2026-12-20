"use client";

import { Button, Textarea, useT } from "@vsolve/ui";
import { savedBase, type WorkBase } from "@vsolve/query/partner-preferences";
import { useState } from "react";

import { usePartnerApplication } from "../../application/queries";
import { WorkBasePicker } from "../../application/view/work-base-picker";
import { useUpdatePartnerProfile, type PartnerProfile } from "../queries";

export function ServicePreferences({ profile }: { profile: PartnerProfile }) {
  const t = useT();
  const application = usePartnerApplication();
  const save = useUpdatePartnerProfile();
  const [open, setOpen] = useState(false);
  const [bio, setBio] = useState<string>();
  const [base, setBase] = useState<WorkBase>();
  const [pending, setPending] = useState(false);
  if (application.data?.track !== "SERVICES") return null;

  function close() {
    setBio(undefined);
    setBase(undefined);
    setOpen(false);
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-3">
      {!open ? <Button variant="outline" onClick={() => { save.reset(); setOpen(true); }}>{t("prefs.edit")}</Button> : <>
        <WorkBasePicker value={base ?? savedBase(profile)} disabled={save.isPending} onChange={setBase} onPending={setPending} />
        <p className="text-sm font-semibold">{t("apply.about.bio.label")}</p>
        <Textarea aria-label={t("apply.about.bio.label")} value={bio ?? profile.biography} maxLength={2000}
          onChange={event => setBio(event.target.value)} disabled={save.isPending} />
        {save.isError && <p role="alert" className="text-danger-text">{t("prefs.error")}</p>}
        <Button disabled={pending || (!base && bio === undefined) || save.isPending} loading={save.isPending}
          onClick={() => save.mutate({ ...(base && { work_base: base }), ...(bio !== undefined && { biography: bio }) }, { onSuccess: close })}>
          {t("prefs.save")}
        </Button>
        <Button disabled={save.isPending} variant="outline" onClick={close}>{t("common.cancel")}</Button>
      </>}
      {!open && save.isSuccess && <p className="text-sm text-text-secondary">{t("prefs.saved")}</p>}
    </div>
  );
}
