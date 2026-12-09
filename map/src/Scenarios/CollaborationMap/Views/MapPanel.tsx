import { useEffect, useMemo, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import * as d3 from "d3";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import worldTopology from "world-atlas/countries-110m.json";
import usTopology from "us-atlas/states-10m.json";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { Panel } from "@core/Panels/Panel";
import { useScenario } from "@core/ScenarioManager/ScenarioManager";
import type { DisplayMode } from "@core/Theme/DesignTokens";
import type { CollaborationMapGlobalContext } from "../CollaborationMapGlobalContext";
import { countRows } from "../MapData";
import InstitutionTooltip from "./InstitutionTooltip";

// The poles are left out: no institution lies beyond 46°S or 70°N, and Mercator stretches them without bound.
const MAP_BOUNDS: [[number, number], [number, number]] = [[-180, -58], [180, 78]];
// The view the map opens on: the contiguous United States (west, north, east, south).
const US_BOUNDS: [[number, number], [number, number]] = [[-125, 50], [-66, 24]];
const MAX_ZOOM = 60;
const MIN_RADIUS = 1.5;
const MAX_RADIUS = 22;
const HUB_RADIUS = 9;
const MAX_ARC_WIDTH = 6;
const MIN_EDGE_WIDTH = 0.5;
const MAX_EDGE_WIDTH = 6;
// The map's own colors, not the WebUVisBox accent: the chrome stays hue-free, the map may carry a hue. Each ocean is
// a faint blue gray close in value to the mode's canvas.
const OCEAN_FILL: Record<DisplayMode, string> = { bright: "#E3E8ED", dark: "#1F252C", neutral: "#2C3238" };
// State lines: the country border's color, thinner and dashed (as Google Maps draws them), so the two levels differ by
// pattern, which survives sub-pixel widths rounding to the same line on low-density screens.
const STATE_BORDER_WIDTH = 1;
const STATE_BORDER_DASH = "3 2";

const topology = worldTopology as unknown as Topology<{ countries: GeometryCollection }>;
const land = feature(topology, topology.objects.countries);
const borders = mesh(topology, topology.objects.countries, (left, right) => left !== right);
const statesTopology = usTopology as unknown as Topology<{ states: GeometryCollection }>;
// Only lines between two states: the 1:10m coastlines would not match the 1:110m land.
const stateBorders = mesh(statesTopology, statesTopology.objects.states, (left, right) => left !== right);

function starPath(radius: number): string {
    const points = d3.range(10).map(index => {
        const angle = (index * Math.PI) / 5 - Math.PI / 2;
        const length = index % 2 === 0 ? radius : radius * 0.45;
        return [Math.cos(angle) * length, Math.sin(angle) * length];
    });
    return `M${points.map(point => point.join(",")).join("L")}Z`;
}

function boundsTransform(projection: d3.GeoProjection, bounds: [[number, number], [number, number]],
                         width: number, height: number): d3.ZoomTransform {
    const [x0, y0] = projection(bounds[0])!;
    const [x1, y1] = projection(bounds[1])!;
    const scale = Math.min(MAX_ZOOM, 0.92 / Math.max((x1 - x0) / width, (y1 - y0) / height));
    return d3.zoomIdentity.translate(width / 2, height / 2).scale(scale).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
}

export default observer(function MapPanel() {
    const context = useScenario().globalContext as CollaborationMapGlobalContext;
    const tokens = useTheme().tokens;
    // Elements held in state through callback refs, not useRef: Panel can rebuild its content's DOM (WebUVisBox wraps it
    // in a ThemeProvider in some display modes), and the observer and zoom must follow the element that exists now.
    const [container, setContainer] = useState<HTMLDivElement | null>(null);
    const [svgElement, setSvgElement] = useState<SVGSVGElement | null>(null);
    const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const [transform, setTransform] = useState(d3.zoomIdentity);

    useEffect(() => {
        if (!container) return;
        const observer = new ResizeObserver(([entry]) =>
            setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
        observer.observe(container);
        return () => observer.disconnect();
    }, [container]);

    const { width, height } = size;
    const projection = useMemo(() => d3.geoMercator().fitSize([Math.max(width, 1), Math.max(height, 1)],
        { type: "MultiPoint", coordinates: MAP_BOUNDS }), [width, height]);
    const path = useMemo(() => d3.geoPath(projection), [projection]);

    const zoomTo = (bounds: [[number, number], [number, number]] | null, animate = true) => {
        if (!svgElement || !zoomRef.current || width === 0) return;
        const target = bounds ? boundsTransform(projection, bounds, width, height) : d3.zoomIdentity;
        const selection = d3.select(svgElement);
        (animate ? selection.transition().duration(600) : selection).call(zoomRef.current.transform as any, target);
    };

    useEffect(() => {
        const svg = svgElement;
        if (!svg || width === 0) return;
        const [[x0, y0], [x1, y1]] = [projection(MAP_BOUNDS[0])!, projection(MAP_BOUNDS[1])!];
        const zoom = d3.zoom<SVGSVGElement, unknown>()
            .scaleExtent([1, MAX_ZOOM])
            .extent([[0, 0], [width, height]])
            .translateExtent([[x0, y1], [x1, y0]])
            .on("zoom", event => setTransform(event.transform));
        zoomRef.current = zoom;
        d3.select(svg).call(zoom).on("dblclick.zoom", null);
        zoomTo(US_BOUNDS, false);
        return () => { d3.select(svg).on(".zoom", null); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [svgElement, projection, width, height]);

    const selected = context.selectedInstitution;
    useEffect(() => {
        if (!selected || selected.longitude === null || selected.latitude === null) return;
        const pad = 6;
        zoomTo([[selected.longitude - pad, selected.latitude + pad / 2], [selected.longitude + pad, selected.latitude - pad / 2]]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [context.focusRequest]);

    const radius = d3.scaleSqrt().domain([0, context.maxCountAllYears]).range([0, MAX_RADIUS]);
    const accent = tokens.accentOnSurface;
    const hubInstitution = context.hubInstitutions.find(institution => institution.latitude !== null);
    const hubPoint = hubInstitution ? projection([hubInstitution.longitude!, hubInstitution.latitude!]) : null;
    const screen = (longitude: number, latitude: number) => transform.apply(projection([longitude, latitude])!);
    // Links are projected with the zoom folded in, so d3 resamples their geodesics at screen resolution: resampled at
    // zoom 1 and scaled up, the segments show as corners. Clipped to the view (by the widest line), so the off-screen
    // part of a long line costs no points; d3 also splits lines at the 180° meridian.
    const linkPath = useMemo(() => {
        const [translateX, translateY] = projection.translate();
        return d3.geoPath(d3.geoMercator()
            .scale(projection.scale() * transform.k)
            .translate([translateX * transform.k + transform.x, translateY * transform.k + transform.y])
            .clipExtent([[-MAX_EDGE_WIDTH, -MAX_EDGE_WIDTH], [width + MAX_EDGE_WIDTH, height + MAX_EDGE_WIDTH]]));
    }, [projection, transform, width, height]);

    const selectedCount = selected ? countRows(selected.counts, context.filter) : 0;
    const arcWidth = d3.scaleSqrt().domain([0, context.maxCountAllYears]).range([1, MAX_ARC_WIDTH]);
    const recordSelected = context.selectedRecord !== null;
    const arcPath = !recordSelected && selected && hubInstitution && selected.longitude !== null && !context.hubIds.has(selected.id)
        ? linkPath({ type: "LineString", coordinates: [[hubInstitution.longitude!, hubInstitution.latitude!], [selected.longitude, selected.latitude!]] })
        : null;

    // Lines from the selected institution, width by people. The hub's institutions (TACC, UT Austin) share one point,
    // so their people draw as one line to the star.
    const edgeTotals = new Map<string, { longitude: number; latitude: number; people: number }>();
    if (selected && selected.longitude !== null && selected.latitude !== null) {
        for (const edge of context.partnerEdges) {
            const isHub = context.hubIds.has(edge.institution.id);
            const anchor = isHub ? hubInstitution : edge.institution;
            if (!anchor || anchor.longitude === null || anchor.latitude === null) continue;
            const key = isHub ? "hub" : edge.institution.id;
            const total = edgeTotals.get(key) ?? { longitude: anchor.longitude, latitude: anchor.latitude, people: 0 };
            total.people += edge.people;
            edgeTotals.set(key, total);
        }
    }
    const edgeWidth = d3.scaleSqrt()
        .domain([0, Math.max(1, ...[...edgeTotals.values()].map(edge => edge.people))]).range([MIN_EDGE_WIDTH, MAX_EDGE_WIDTH]);
    const involvedIds = new Set(context.selectedRecord?.institutionPeople.map(([institutionId]) => institutionId) ?? []);

    const hovered = context.hoveredInstitution;
    const hoveredPoint = hovered && hovered.longitude !== null ? screen(hovered.longitude, hovered.latitude!) : null;
    const highlightIds = new Set([context.selectedInstitutionId, context.hoveredInstitutionId]);

    return (
        <Panel panelName="Map" scene>
            <Box ref={setContainer} sx={{ position: "relative", width: 1, flex: 1, minHeight: 0, overflow: "hidden",
                                          bgcolor: OCEAN_FILL[tokens.mode] }}>
                <svg ref={setSvgElement} width={width} height={height} role="img"
                     aria-label="Institutions collaborating with TACC on a Mercator world map"
                     style={{ display: "block", cursor: "grab", touchAction: "none" }}
                     onClick={event => { if (event.target === event.currentTarget || (event.target as SVGElement).dataset.land) context.selectInstitution(null); }}>
                    <g transform={transform.toString()}>
                        <path data-land="1" d={path(land) ?? undefined} fill={tokens.surface} />
                        <path d={path(stateBorders) ?? undefined} fill="none" stroke={tokens.border}
                              strokeWidth={STATE_BORDER_WIDTH} strokeDasharray={STATE_BORDER_DASH}
                              vectorEffect="non-scaling-stroke" pointerEvents="none" />
                        <path d={path(borders) ?? undefined} fill="none" stroke={tokens.border} strokeWidth={1.5}
                              vectorEffect="non-scaling-stroke" pointerEvents="none" />
                    </g>
                    <g>
                        {selected && [...edgeTotals.entries()].map(([key, edge]) => (
                            <path key={key} fill="none" stroke={tokens.text} strokeOpacity={recordSelected ? 0.7 : 0.15}
                                  strokeLinecap="round" strokeWidth={edgeWidth(edge.people)}
                                  pointerEvents="none"
                                  d={linkPath({ type: "LineString", coordinates: [[selected.longitude!, selected.latitude!], [edge.longitude, edge.latitude]] }) ?? undefined} />
                        ))}
                        {arcPath && (
                            <path d={arcPath} fill="none" stroke={accent} strokeLinecap="round"
                                  strokeWidth={arcWidth(selectedCount)} pointerEvents="none" />
                        )}
                    </g>
                    <g>
                        {context.mappedInstitutionCounts.map(({ institution, count }) => {
                            const [x, y] = screen(institution.longitude!, institution.latitude!);
                            if (x < -MAX_RADIUS || y < -MAX_RADIUS || x > width + MAX_RADIUS || y > height + MAX_RADIUS) return null;
                            const highlighted = highlightIds.has(institution.id);
                            // With a collaboration selected, the institutions not on it fade.
                            const faded = recordSelected && !highlighted && !involvedIds.has(institution.id);
                            return (
                                <circle key={institution.id} cx={x} cy={y} r={Math.max(MIN_RADIUS, radius(count))}
                                        fill={highlighted ? accent : tokens.text} fillOpacity={highlighted ? 0.9 : faded ? 0.05 : 0.28}
                                        stroke={highlighted ? accent : tokens.text} strokeOpacity={highlighted ? 1 : faded ? 0.1 : 0.55}
                                        strokeWidth={highlighted ? 1.5 : 0.6} style={{ cursor: "pointer" }}
                                        onPointerEnter={() => context.setHoveredInstitution(institution.id)}
                                        onPointerLeave={() => context.setHoveredInstitution(null)}
                                        onClick={() => context.selectInstitution(institution.id)} />
                            );
                        })}
                    </g>
                    {hubPoint && hubInstitution && (() => {
                        const [x, y] = transform.apply(hubPoint);
                        return (
                            <path d={starPath(HUB_RADIUS)} transform={`translate(${x},${y})`} fill={accent}
                                  stroke={tokens.canvas} strokeWidth={1.5} style={{ cursor: "pointer" }}
                                  onPointerEnter={() => context.setHoveredInstitution(hubInstitution.id)}
                                  onPointerLeave={() => context.setHoveredInstitution(null)}
                                  onClick={() => context.selectInstitution(hubInstitution.id)} />
                        );
                    })()}
                </svg>
                {hovered && hoveredPoint && <InstitutionTooltip institution={hovered} x={hoveredPoint[0]} y={hoveredPoint[1]}
                                                                containerWidth={width} containerHeight={height} />}
                <Box sx={{ position: "absolute", top: 8, left: 8, display: "flex", gap: 0.5 }}>
                    <Button size="small" variant="outlined" sx={{ bgcolor: tokens.surface }} onClick={() => zoomTo(US_BOUNDS)}>US</Button>
                    <Button size="small" variant="outlined" sx={{ bgcolor: tokens.surface }} onClick={() => zoomTo(null)}>World</Button>
                </Box>
                <SizeLegend maxCount={context.maxCountAllYears} radius={radius} />
                <Typography variant="caption" sx={{ position: "absolute", left: 8, bottom: 6, color: "text.secondary",
                                                    bgcolor: tokens.surface, px: 0.75, borderRadius: 1 }}>
                    {context.loadError ?? (context.data
                        ? `${context.mappedInstitutionCounts.length.toLocaleString()} institutions shown · ` +
                          `${context.unmappedInstitutionCount.toLocaleString()} without coordinates, not mapped`
                        : "Loading…")}
                </Typography>
            </Box>
        </Panel>
    );
});

function SizeLegend({ maxCount, radius }: { maxCount: number; radius: d3.ScalePower<number, number> }) {
    const tokens = useTheme().tokens;
    const values = [...new Set([maxCount, Math.round(maxCount / 4), Math.max(1, Math.round(maxCount / 25))])]
        .filter(value => value > 0);
    const largest = radius(values[0]);
    return (
        <Box sx={{ position: "absolute", right: 8, bottom: 6, bgcolor: tokens.surface, borderRadius: 1, px: 1, py: 0.5 }}>
            <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>Collaborations</Typography>
            <svg width={largest * 2 + 60} height={largest * 2 + 10} viewBox={`0 -6 ${largest * 2 + 60} ${largest * 2 + 10}`}>
                {values.map(value => {
                    const r = Math.max(MIN_RADIUS, radius(value));
                    return (
                        <g key={value}>
                            <circle cx={largest + 1} cy={largest * 2 + 2 - r} r={r} fill="none" stroke={tokens.textSecondary} />
                            <line x1={largest + 1} x2={largest * 2 + 8} y1={largest * 2 + 2 - 2 * r} y2={largest * 2 + 2 - 2 * r}
                                  stroke={tokens.textMuted} strokeDasharray="2 2" />
                            <text x={largest * 2 + 10} y={largest * 2 + 2 - 2 * r} dy="0.35em" fontSize={10}
                                  fill={tokens.textSecondary}>{value.toLocaleString()}</text>
                        </g>
                    );
                })}
            </svg>
        </Box>
    );
}
