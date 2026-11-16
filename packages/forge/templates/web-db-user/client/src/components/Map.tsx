/**
 * GOOGLE MAPS FRONTEND INTEGRATION - ESSENTIAL GUIDE
 *
 * USAGE FROM PARENT COMPONENT:
 * ======
 *
 * const mapRef = useRef<google.maps.Map | null>(null);
 *
 * <MapView
 *   initialCenter={{ lat: 40.7128, lng: -74.0060 }}
 *   initialZoom={15}
 *   onMapReady={(map) => {
 *     mapRef.current = map; // Store to control map from parent anytime, google map itself is in charge of the re-rendering, not react state.
 * </MapView>
 *
 * ======
 * Available Libraries and Core Features:
 * -------------------------------
 * 📍 MARKER (from `marker` library)
 * - Attaches to map using { map, position }
 * new google.maps.marker.AdvancedMarkerElement({
 *   map,
 *   position: { lat: 37.7749, lng: -122.4194 },
 *   title: "San Francisco",
 * });
 *
 * -------------------------------
 * 🏢 PLACES (from `places` library)
 * - Does not attach directly to map; use data with your map manually.
 * const place = new google.maps.places.Place({ id: PLACE_ID });
 * await place.fetchFields({ fields: ["displayName", "location"] });
 * map.setCenter(place.location);
 * new google.maps.marker.AdvancedMarkerElement({ map, position: place.location });
 *
 * -------------------------------
 * 🧭 GEOCODER (from `geocoding` library)
 * - Standalone service; manually apply results to map.
 * const geocoder = new google.maps.Geocoder();
 * geocoder.geocode({ address: "New York" }, (results, status) => {
 *   if (status === "OK" && results[0]) {
 *     map.setCenter(results[0].geometry.location);
 *     new google.maps.marker.AdvancedMarkerElement({
 *       map,
 *       position: results[0].geometry.location,
 *     });
 *   }
 * });
 *
 * -------------------------------
 * 📐 GEOMETRY (from `geometry` library)
 * - Pure utility functions; not attached to map.
 * const dist = google.maps.geometry.spherical.computeDistanceBetween(p1, p2);
 *
 * -------------------------------
 * 🛣️ ROUTES (from `routes` library)
 * - Combines DirectionsService (standalone) + DirectionsRenderer (map-attached)
 * const directionsService = new google.maps.DirectionsService();
 * const directionsRenderer = new google.maps.DirectionsRenderer({ map });
 * directionsService.route(
 *   { origin, destination, travelMode: "DRIVING" },
 *   (res, status) => status === "OK" && directionsRenderer.setDirections(res)
 * );
 *
 * -------------------------------
 * 🌦️ MAP LAYERS (attach directly to map)
 * - new google.maps.TrafficLayer().setMap(map);
 * - new google.maps.TransitLayer().setMap(map);
 * - new google.maps.BicyclingLayer().setMap(map);
 *
 * -------------------------------
 * ✅ SUMMARY
 * - “map-attached” → AdvancedMarkerElement, DirectionsRenderer, Layers.
 * - “standalone” → Geocoder, DirectionsService, DistanceMatrixService, ElevationService.
 * - “data-only” → Place, Geometry utilities.
 */

import { useEffect, useRef, useState } from "react";
import { usePersistFn } from "@/hooks/usePersistFn";
import { cn } from "@/lib/utils";

export interface MapPosition {
  readonly lat: number;
  readonly lng: number;
}

export interface GoogleMapInstance {
  addListener(eventName: string, listener: () => void): GoogleMapListener;
  fitBounds(bounds: GoogleMapBounds, padding?: number): void;
  setCenter(position: MapPosition): void;
  setZoom(zoom: number): void;
}

interface AttestedMapContainer extends HTMLDivElement {
  __manusGoogleMapInstance?: GoogleMapInstance;
}

interface GoogleMapListener {
  remove(): void;
}

interface GoogleMapBounds {
  extend(position: MapPosition): void;
}

interface GoogleMapMarker {
  addListener(eventName: "click", listener: () => void): void;
  setMap(map: GoogleMapInstance | null): void;
}

interface GoogleMapsApi {
  readonly maps: {
    readonly Map: new (
      element: HTMLElement,
      options: Record<string, unknown>,
    ) => GoogleMapInstance;
    readonly Marker: new (options: Record<string, unknown>) => GoogleMapMarker;
    readonly LatLngBounds: new () => GoogleMapBounds;
    readonly event: { clearInstanceListeners(instance: object): void };
  };
}

declare global {
  interface Window {
    google?: GoogleMapsApi;
  }
}

const API_KEY = import.meta.env.VITE_FRONTEND_FORGE_API_KEY;
const FORGE_BASE_URL =
  import.meta.env.VITE_FRONTEND_FORGE_API_URL ||
  "https://forge.butterfly-effect.dev";
const MAPS_PROXY_URL = `${FORGE_BASE_URL}/v1/maps/proxy`;

let mapScriptPromise: Promise<GoogleMapsApi> | undefined;

export function loadMapScript(): Promise<GoogleMapsApi> {
  if (window.google?.maps) return Promise.resolve(window.google);
  if (!API_KEY) return Promise.reject(new Error("Map service is not configured"));
  if (mapScriptPromise) return mapScriptPromise;
  const pendingScript = new Promise<GoogleMapsApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${MAPS_PROXY_URL}/maps/api/js?key=${API_KEY}&v=weekly&libraries=marker,places,geocoding,geometry`;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.onload = () => {
      if (window.google?.maps) resolve(window.google);
      else reject(new Error("Map service loaded without an API"));
    };
    script.onerror = () => {
      reject(new Error("Map service could not be loaded"));
    };
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    mapScriptPromise = undefined;
    throw error;
  });
  mapScriptPromise = pendingScript;
  return pendingScript;
}

export interface MapPoint {
  readonly id: string;
  readonly label: string;
  readonly position: MapPosition;
}

export interface MapViewProps {
  className?: string;
  initialCenter?: MapPosition;
  initialZoom?: number;
  onMapReady?: (map: GoogleMapInstance) => void;
  onMapError?: (error: Error) => void;
  onMarkerSelect?: (pointId: string) => void;
  points?: readonly MapPoint[];
  ariaLabel?: string;
}

export function MapView({
  className,
  initialCenter = { lat: 37.7749, lng: -122.4194 },
  initialZoom = 12,
  onMapReady,
  onMapError,
  onMarkerSelect,
  points = [],
  ariaLabel = "Interactive map",
}: MapViewProps) {
  const mapContainer = useRef<AttestedMapContainer>(null);
  const map = useRef<GoogleMapInstance | null>(null);
  const [mapInstance, setMapInstance] = useState<GoogleMapInstance | null>(null);
  const [tilesReady, setTilesReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [panRevision, setPanRevision] = useState(0);
  const [zoomRevision, setZoomRevision] = useState(0);
  const [selectionRevision, setSelectionRevision] = useState(0);

  const init = usePersistFn(async () => {
    try {
      await loadMapScript();
      if (!mapContainer.current || !window.google?.maps) {
        throw new Error("Map container is not available");
      }
      map.current = new window.google.maps.Map(mapContainer.current, {
        zoom: initialZoom,
        center: initialCenter,
        mapTypeControl: true,
        fullscreenControl: true,
        zoomControl: true,
        streetViewControl: true,
        mapId: "DEMO_MAP_ID",
      });
      mapContainer.current.__manusGoogleMapInstance = map.current;
      setMapInstance(map.current);
      setTilesReady(false);
      setLoadError(null);
    } catch (error) {
      const resolvedError = error instanceof Error ? error : new Error(String(error));
      setLoadError(resolvedError.message);
      onMapError?.(resolvedError);
    }
  });

  useEffect(() => {
    init();
    const container = mapContainer.current;
    return () => {
      if (container) delete container.__manusGoogleMapInstance;
    };
  }, [init]);

  const notifyMapReady = usePersistFn(() => {
    if (!mapInstance) return;
    setTilesReady(true);
    onMapReady?.(mapInstance);
  });

  useEffect(() => {
    if (!mapInstance) return;
    const listener = mapInstance.addListener("tilesloaded", notifyMapReady);
    return () => listener.remove();
  }, [mapInstance, notifyMapReady]);

  useEffect(() => {
    if (!mapInstance) return;
    const panListener = mapInstance.addListener("dragend", () => {
      setPanRevision((revision) => revision + 1);
    });
    const zoomListener = mapInstance.addListener("zoom_changed", () => {
      setZoomRevision((revision) => revision + 1);
    });
    return () => {
      panListener.remove();
      zoomListener.remove();
    };
  }, [mapInstance]);

  useEffect(() => {
    const currentMap = mapInstance;
    const maps = window.google?.maps;
    if (!currentMap || !maps || points.length === 0) return;
    const bounds = new maps.LatLngBounds();
    const markers = points.map((point) => {
      bounds.extend(point.position);
      const marker = new maps.Marker({
        map: currentMap,
        position: point.position,
        title: point.label,
      });
      marker.addListener("click", () => {
        setSelectionRevision((revision) => revision + 1);
        onMarkerSelect?.(point.id);
      });
      return marker;
    });
    if (points.length === 1) {
      currentMap.setCenter(points[0].position);
      currentMap.setZoom(Math.max(initialZoom, 14));
    } else {
      currentMap.fitBounds(bounds, 48);
    }
    return () => {
      for (const marker of markers) {
        maps.event.clearInstanceListeners(marker);
        marker.setMap(null);
      }
    };
  }, [initialZoom, mapInstance, onMarkerSelect, points]);

  return (
    <div
      ref={mapContainer}
      data-map-provider="google-maps"
      data-map-status={loadError ? "error" : tilesReady ? "ready" : "loading"}
      data-map-point-count={points.length}
      data-map-first-marker-label={points[0]?.label}
      data-map-pan-revision={panRevision}
      data-map-zoom-revision={zoomRevision}
      data-map-selection-revision={selectionRevision}
      role="application"
      aria-label={ariaLabel}
      className={cn("h-[500px] w-full", className)}
    >
      {loadError ? <span className="sr-only">{loadError}</span> : null}
    </div>
  );
}
