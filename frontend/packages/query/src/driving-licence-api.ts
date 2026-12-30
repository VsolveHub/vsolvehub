import { ApiRequestError, request, type ApiClient } from "@vsolve/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  missingDetails,
  type LicenceDetails,
  type LicenceField,
  type LicenceRental,
  type LicenceSide,
} from "./driving-licence";
import { friendlyErrorMessage } from "./error-presentation";
import { selfDriveKeys } from "./self-drive-api";
import type { PaperFile } from "./vehicle-listing-api";

/** Adding a driving licence and seeing where it stands. Each app passes its own client. */

const licenceKeys = {
  all: [...selfDriveKeys.all, "licence"] as const,
  status: (rental: LicenceRental | null) => [...licenceKeys.all, rental] as const,
};

/** Null: the rental the customer last added a licence for. */
export function useLicenceStatus(client: ApiClient, rental: LicenceRental | null) {
  return useQuery({
    queryKey: licenceKeys.status(rental),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/rentals/vehicles/licence", {
          params: {
            query: rental
              ? { vehicle: rental.vehicleId, starts_at: rental.startsAt, days: rental.days }
              : {},
          },
        }),
      ),
  });
}

export type LicencePhotoState =
  | { step: "empty" }
  | { step: "sending"; percent: number; preview: string }
  | { step: "sent"; id: string; preview: string }
  | { step: "failed"; message: string };

const EMPTY: LicencePhotoState = { step: "empty" };
const NO_PHOTOS: Record<LicenceSide, LicencePhotoState> = { FRONT: EMPTY, BACK: EMPTY };

async function sendPhoto(
  client: ApiClient,
  side: LicenceSide,
  file: PaperFile,
  onProgress: (percent: number) => void,
): Promise<string> {
  const { sizeBytes, sha256 } = await file.describe();
  const grant = await request(() =>
    client.POST("/api/v1/rentals/vehicles/licence/photos", {
      body: { side, content_type: file.contentType, size_bytes: sizeBytes, sha256 },
    }),
  );
  await file.put(grant.upload_url, onProgress);
  return grant.photo_id;
}

/** C20. Each photo is sent as soon as it is chosen; the details go with the button. */
export function useLicenceForm(client: ApiClient, rental: LicenceRental, onSent: () => void) {
  const queryClient = useQueryClient();
  const [photos, setPhotos] = useState(NO_PHOTOS);
  const [details, setDetails] = useState<LicenceDetails>({
    number: "",
    expiresOn: null,
    dateOfBirth: null,
  });
  const [tried, setTried] = useState(false);

  const setPhoto = (side: LicenceSide, photo: LicencePhotoState) =>
    setPhotos((before) => ({ ...before, [side]: photo }));
  const sentIds: Partial<Record<LicenceSide, string>> = {};
  if (photos.FRONT.step === "sent") sentIds.FRONT = photos.FRONT.id;
  if (photos.BACK.step === "sent") sentIds.BACK = photos.BACK.id;
  const missing = missingDetails(sentIds, details);

  const submission = useMutation({
    mutationFn: (body: { front: string; back: string; expiresOn: string; dateOfBirth: string }) =>
      request(() =>
        client.POST("/api/v1/rentals/vehicles/licence", {
          body: {
            vehicle_id: rental.vehicleId,
            starts_at: rental.startsAt,
            days: rental.days,
            front_id: body.front,
            back_id: body.back,
            licence_number: details.number.trim(),
            expires_on: body.expiresOn,
            date_of_birth: body.dateOfBirth,
          },
        }),
      ),
    // Nothing typed here may stay in memory after it has been sent.
    gcTime: 0,
    onSuccess: (status) => {
      queryClient.removeQueries({ queryKey: licenceKeys.all });
      queryClient.setQueryData(licenceKeys.status(null), status);
      onSent();
    },
    onError: (error) => {
      // The server would not take a photo, so both are asked for again.
      if (error instanceof ApiRequestError && error.code.startsWith("licence_photo_")) {
        if (error.code !== "licence_photo_unavailable") setPhotos(NO_PHOTOS);
      }
    },
  });

  return {
    photos,
    details,
    sending: photos.FRONT.step === "sending" || photos.BACK.step === "sending",
    submitting: submission.isPending,
    /** Why the server refused it. */
    refused: submission.isError ? friendlyErrorMessage(submission.error) : null,
    /** Shown only once the customer has tried to send it. */
    problem: (field: LicenceField): string | undefined => (tried ? missing[field] : undefined),
    change: (change: Partial<LicenceDetails>) => {
      submission.reset();
      setDetails((before) => ({ ...before, ...change }));
    },
    refusePhoto: (side: LicenceSide, message: string) => setPhoto(side, { step: "failed", message }),
    addPhoto: async (side: LicenceSide, file: PaperFile, preview: string) => {
      submission.reset();
      setPhoto(side, { step: "sending", percent: 0, preview });
      try {
        const id = await sendPhoto(client, side, file, (percent) =>
          setPhoto(side, { step: "sending", percent, preview }),
        );
        setPhoto(side, { step: "sent", id, preview });
      } catch (error) {
        setPhoto(side, {
          step: "failed",
          message:
            error instanceof ApiRequestError
              ? friendlyErrorMessage(error)
              : "The photo did not upload. Try again.",
        });
      }
    },
    /** False when something is missing, so the page can go to it. */
    submit: (): boolean => {
      setTried(true);
      const { expiresOn, dateOfBirth } = details;
      if (Object.keys(missing).length > 0) return false;
      if (!sentIds.FRONT || !sentIds.BACK || !expiresOn || !dateOfBirth) return false;
      submission.mutate({ front: sentIds.FRONT, back: sentIds.BACK, expiresOn, dateOfBirth });
      return true;
    },
  };
}

export type LicenceForm = ReturnType<typeof useLicenceForm>;
