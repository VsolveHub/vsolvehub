import { request, type ApiClient, type Schemas } from "@vsolve/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  Vehicle,
  VehiclePaperKind,
  VehiclePatch,
  VehicleWrite,
} from "./vehicle-listing";

/** The partner's vehicles, for the website and the app. Each app passes its own client. */

export const vehicleKeys = {
  access: ["self-drive", "access"] as const,
  all: ["partner-vehicles"] as const,
  list: () => [...vehicleKeys.all, "list"] as const,
  one: (id: string) => [...vehicleKeys.all, "one", id] as const,
  calendar: (id: string) => [...vehicleKeys.all, "calendar", id] as const,
};

export type SelfDriveAccess = "loading" | "open" | "closed";

/**
 * Whether self-drive is open to this account. A failed read counts as closed, so the screens stay
 * hidden instead of showing something the server would refuse. `who` keeps a signed-out answer from
 * being used after signing in: before launch only testers get a yes.
 */
export function useSelfDriveAccess(client: ApiClient, who = "partner", enabled = true): SelfDriveAccess {
  const access = useQuery({
    queryKey: [...vehicleKeys.access, who],
    queryFn: () => request(() => client.GET("/api/v1/rentals/vehicles/access")),
    enabled,
    staleTime: 5 * 60_000,
  });
  if (enabled && access.data?.open === true) return "open";
  return access.isLoading ? "loading" : "closed";
}

/** Every entry to the self-drive screens waits for a clear yes. */
export const useSelfDriveOpen = (client: ApiClient, enabled = true, who = "partner"): boolean =>
  useSelfDriveAccess(client, who, enabled) === "open" && enabled;

export function usePartnerVehicles(client: ApiClient) {
  return useQuery({
    queryKey: vehicleKeys.list(),
    queryFn: () => request(() => client.GET("/api/v1/partner/rentals/vehicles")),
  });
}

export function usePartnerVehicle(client: ApiClient, id: string) {
  return useQuery({
    queryKey: vehicleKeys.one(id),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/{vehicle_id}", {
          params: { path: { vehicle_id: id } },
        }),
      ),
  });
}

/** How one app reads a chosen file and sends its bytes to storage. */
export interface PaperFile {
  contentType: string;
  describe: () => Promise<{ sizeBytes: number; sha256: string }>;
  /** `percent` is 0 to 100. */
  put: (url: string, onProgress: (percent: number) => void) => Promise<void>;
}

export interface PaperUpload {
  kind: VehiclePaperKind;
  file: PaperFile;
  expiresOn: string | null;
  onProgress?: (percent: number) => void;
}

async function uploadPaper(client: ApiClient, vehicleId: string, paper: PaperUpload) {
  const { sizeBytes, sha256 } = await paper.file.describe();
  const grant = await request(() =>
    client.POST("/api/v1/partner/rentals/vehicles/{vehicle_id}/papers", {
      params: { path: { vehicle_id: vehicleId } },
      body: {
        kind: paper.kind,
        content_type: paper.file.contentType,
        size_bytes: sizeBytes,
        sha256,
      },
    }),
  );
  await paper.file.put(grant.upload_url, (percent) => paper.onProgress?.(percent));
  return request(() =>
    client.POST("/api/v1/partner/rentals/vehicles/{vehicle_id}/papers/{paper_id}", {
      params: { path: { vehicle_id: vehicleId, paper_id: grant.paper_id } },
      body: { expires_on: paper.expiresOn },
    }),
  );
}

/** Every change to one vehicle. Each answers with the vehicle as it now stands. */
export function useVehicleChanges(client: ApiClient, id: string) {
  const queryClient = useQueryClient();
  const path = { params: { path: { vehicle_id: id } } };
  const show = (vehicle: Vehicle) => {
    queryClient.setQueryData(vehicleKeys.one(id), vehicle);
    void queryClient.invalidateQueries({ queryKey: vehicleKeys.list() });
  };
  const reread = () => queryClient.invalidateQueries({ queryKey: vehicleKeys.one(id) });

  const save = useMutation({
    mutationFn: (body: VehiclePatch) =>
      request(() => client.PATCH("/api/v1/partner/rentals/vehicles/{vehicle_id}", { ...path, body })),
    onSuccess: show,
  });
  const act = useMutation({
    mutationFn: (action: Schemas["VehicleActionActionEnum"]) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/{vehicle_id}/action", {
          ...path,
          body: { action },
        }),
      ),
    onSuccess: show,
    onError: reread,
  });
  const upload = useMutation({
    mutationFn: (paper: PaperUpload) => uploadPaper(client, id, paper),
    onSuccess: show,
    onError: reread,
  });
  const setExpiry = useMutation({
    mutationFn: ({ paperId, expiresOn }: { paperId: string; expiresOn: string }) =>
      request(() =>
        client.PATCH("/api/v1/partner/rentals/vehicles/{vehicle_id}/papers/{paper_id}", {
          params: { path: { vehicle_id: id, paper_id: paperId } },
          body: { expires_on: expiresOn },
        }),
      ),
    onSuccess: show,
    onError: reread,
  });
  const remove = useMutation({
    mutationFn: async () => {
      await request(() => client.DELETE("/api/v1/partner/rentals/vehicles/{vehicle_id}", path));
    },
    onSuccess: () => {
      queryClient.setQueryData<Vehicle[]>(vehicleKeys.list(), (list) =>
        list?.filter((vehicle) => vehicle.id !== id),
      );
      void queryClient.invalidateQueries({ queryKey: vehicleKeys.list() });
    },
  });
  return { save, act, upload, setExpiry, remove };
}

export function useCreateVehicle(client: ApiClient) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: VehicleWrite) =>
      request(() => client.POST("/api/v1/partner/rentals/vehicles", { body })),
    onSuccess: (vehicle) => {
      queryClient.setQueryData(vehicleKeys.one(vehicle.id), vehicle);
      void queryClient.invalidateQueries({ queryKey: vehicleKeys.list() });
    },
  });
}

/** The days one vehicle is booked or blocked. */
export function useVehicleCalendar(client: ApiClient, id: string | null) {
  return useQuery({
    queryKey: vehicleKeys.calendar(id ?? ""),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/partner/rentals/vehicles/{vehicle_id}/calendar", {
          params: { path: { vehicle_id: id as string } },
        }),
      ),
    enabled: id !== null,
  });
}

export function useCalendarChange(client: ApiClient, id: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Schemas["VehicleCalendarChangeRequest"]) =>
      request(() =>
        client.POST("/api/v1/partner/rentals/vehicles/{vehicle_id}/calendar", {
          params: { path: { vehicle_id: id as string } },
          body,
        }),
      ),
    onSuccess: (calendar) => queryClient.setQueryData(vehicleKeys.calendar(id ?? ""), calendar),
    // A booking may have taken the day since this was opened.
    onError: () => queryClient.invalidateQueries({ queryKey: vehicleKeys.calendar(id ?? "") }),
  });
}
