import { useMutation, useQuery } from "@tanstack/react-query";
import { request, type ApiClient, type Schemas } from "@vsolve/api-client";
import { useEffect, useId, useState } from "react";
import { isValidPin, normalisePin } from "./partner-areas";
import { measuredAccuracy, type WorkBase, type WorkPoint } from "./partner-preferences";

type Place = Schemas["PlaceSuggestion"];
type DevicePoint = { latitude: number; longitude: number; accuracy?: number | null };

export interface PickerProps {
  value: WorkBase | null;
  disabled: boolean;
  onChange: (base: WorkBase) => void;
  onPending: (pending: boolean) => void;
  canRequest?: (pin: string) => boolean;
  onRequest?: (pin: string) => void;
}

export function useWorkBasePicker(
  { value, onChange, onPending, canRequest }: PickerProps,
  client: () => ApiClient,
  currentPosition: () => Promise<DevicePoint>,
) {
  const id = useId();
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [editing, setEditing] = useState(!value?.base_postal_code);
  const [point, setPoint] = useState<WorkPoint | null>(null);
  const [label, setLabel] = useState("");
  const [selection, setSelection] = useState<WorkBase | null>(null);
  const [expanded, setExpanded] = useState(false);
  const active = selection ?? (point || editing ? null : value);
  const pin = point?.base_postal_code || active?.base_postal_code;
  const query = search.trim();
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 350);
    return () => clearTimeout(timer);
  }, [query]);

  const searching = editing && term === query && term.length >= 3 && (!/^\d+$/.test(term) || isValidPin(term));
  const places = useQuery({
    queryKey: ["geocoding", "search", term.toLowerCase()],
    queryFn: () => request(() => client().GET("/api/v1/geocoding/search/", { params: { query: { q: term } } })),
    enabled: searching,
    retry: false,
    staleTime: 10 * 60_000,
  });

  const locate = useMutation({
    mutationFn: async (place?: Place) => {
      let body;
      if (place) {
        body = { latitude: place.latitude, longitude: place.longitude };
      } else {
        const fix = await currentPosition();
        if (!measuredAccuracy(fix.accuracy)) throw new Error("accuracy");
        body = { latitude: fix.latitude.toFixed(6), longitude: fix.longitude.toFixed(6) };
      }
      const found = await request(() => client().POST("/api/v1/geocoding/reverse/", { body }));
      const code = normalisePin(found.postal_code);
      if (!isValidPin(code)) throw new Error("postal_code");
      return { name: found.locality || found.city || found.formatted_address,
        point: { base_latitude: body.latitude, base_longitude: body.longitude, base_postal_code: code } };
    },
    onSuccess: result => {
      setSearch("");
      setPoint(result.point);
      setLabel(result.name);
      setSelection(null);
      setEditing(false);
      onPending(true);
    },
    onError: () => onPending(false),
    retry: false,
  });

  // The preview contains no customer details. Only the POST body contains the precise position.
  const [revision, setRevision] = useState(0);
  const preview = useQuery({
    queryKey: ["partner", "coverage-preview", id, revision, active?.travel_radius_km],
    queryFn: () => request(() => client().POST("/api/v1/partner/coverage-preview/", { body: active! })),
    enabled: !!active?.base_postal_code,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: snapshot => snapshot.state.data?.pending && snapshot.state.dataUpdateCount < 5 ? 2500 : false,
  });
  const areas = preview.data?.areas ?? [];
  const requested = editing ? query : pin;
  const requestPin = requested && isValidPin(requested) && canRequest?.(requested)
    && (editing || (preview.isSuccess && !preview.data.pending && !areas.length))
    ? requested : null;
  const options = searching ? places.data?.results ?? [] : [];
  const loading = preview.isLoading || (!!preview.data?.pending && preview.isFetching);

  useEffect(() => {
    if (!selection || !areas.length) return;
    onChange(selection);
    setSelection(null);
    setPoint(null);
    onPending(false);
  }, [selection, areas.length, onChange, onPending]);

  function changeLocation() {
    setSelection(null);
    setPoint(null);
    setLabel("");
    setSearch("");
    setEditing(true);
    locate.reset();
    onPending(true);
  }
  function cancel() {
    changeLocation();
    setEditing(!value?.base_postal_code);
    setRevision(r => r + 1);
    onPending(false);
  }
  function choose(km: WorkBase["travel_radius_km"]) {
    const base = point ?? active;
    if (!base?.base_postal_code) return;
    onPending(true);
    setExpanded(false);
    setRevision(r => r + 1);
    setSelection({ ...base, travel_radius_km: km });
  }
  function find(place?: Place) {
    onPending(true);
    locate.mutate(place);
  }
  const denied = !!locate.error && typeof locate.error === "object" && "code" in locate.error && locate.error.code === 1;
  return { search, setSearch, editing, active, pin, label, changeLocation, cancel, choose, find,
    expanded, setExpanded, areas, preview, places, requestPin, options, loading, working: locate.isPending, failed: locate.isError,
    denied, searching, canCancel: !!point || !!selection || !!value };
}
