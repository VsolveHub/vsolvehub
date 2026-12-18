"use client";

import { useQuery } from "@tanstack/react-query";
import { request } from "@vsolve/api-client";
import { useTranslator, Field, Input, Textarea, useT } from "@vsolve/ui";
import { bandForYears, bands, experienceLabel } from "@vsolve/query/partner-preferences";
import { Choice } from "./choice";
import { useEffect } from "react";

import { getApiClient } from "@/lib/api/browser";

import { isListingTrack } from "../model/steps";
import { useApplicationEditor, useProceedDisabled } from "./application-editor";

export function AboutStep() {
  const t = useT();
  const { draft, update, isReadOnly, application } = useApplicationEditor();
  const isStayHost = application?.track === "STAY_HOST";
  const isRentalOwner = application?.track === "RENTAL_OWNER";
  const isListing = isListingTrack(application?.track);

  // The name given at sign-up. Offered as the starting value so nobody types it twice.
  const profile = useQuery({
    queryKey: ["auth", "profile"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/auth/profile/")),
    staleTime: 5 * 60 * 1000,
  });
  const signUpName = (profile.data?.full_name ?? "").trim();
  useEffect(() => {
    if (!isReadOnly && signUpName && !draft.displayName.trim()) {
      update({ displayName: signUpName });
    }
    // Only when the sign-up name arrives; never overwrite what the partner typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signUpName]);

  const isNameInvalid =
    draft.displayName.trim().length > 0 && draft.displayName.trim().length < 2;
  // Years of experience is for people who travel to do work; a host lists a property.
  const { locale } = useTranslator();
  const selected = draft.experienceBand || bandForYears(draft.experienceYears);
  const isExperienceMissing = !isListing && !selected;

  useProceedDisabled(draft.displayName.trim().length < 2 || isExperienceMissing);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5">
        {/* Full Name */}
        <Field
          required
          label={t("apply.about.fullName.label")}
          error={isNameInvalid ? t("apply.about.fullName.error") : undefined}
        >
          <Input
            name="display_name"
            autoComplete="name"
            maxLength={120}
            placeholder={t("apply.about.fullName.placeholder")}
            value={draft.displayName}
            disabled={isReadOnly}
            onChange={(event) => update({ displayName: event.target.value })}
          />
        </Field>

        {isListing ? null : (
          <Field required label={t("apply.about.experience.label")}>
            <div className="flex flex-row flex-wrap gap-2">
              {bands.map(band => (
                <Choice key={band} selected={selected === band} disabled={isReadOnly}
                  label={experienceLabel({ experience_band: band, experience_years: null }, locale)}
                  onPress={() => update({ experienceBand: band })} />
              ))}
            </div>
          </Field>
        )}
      </div>

      {/* Bio / About Your Work */}
      {isListing && <Field label={t("apply.about.bioListing.label")}>
        <Textarea
          name="biography"
          maxLength={2000}
          rows={4}
          placeholder={
            isStayHost
              ? t("apply.about.bio.placeholder.stayHost")
              : isRentalOwner
                ? t("apply.about.bio.placeholder.rentalOwner")
                : t("apply.about.bio.placeholder.services")
          }
          value={draft.biography}
          disabled={isReadOnly}
          onChange={(event) => update({ biography: event.target.value })}
        />
        <div className="flex justify-end text-[11px] text-text-muted mt-1">
          <span>{draft.biography.length} / 2000</span>
        </div>
      </Field>}
    </div>
  );
}
