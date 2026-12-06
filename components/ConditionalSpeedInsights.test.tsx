import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ConditionalSpeedInsights from "./ConditionalSpeedInsights";

const usePathname = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => usePathname() }));
vi.mock("@vercel/speed-insights/next", () => ({ SpeedInsights: () => <div data-testid="speed-insights" /> }));

describe("Speed Insights route boundary", () => {
  it("omits the telemetry script from recruitment review", () => {
    usePathname.mockReturnValue("/work/trumpet-trainer/recruitment");
    render(<ConditionalSpeedInsights />);
    expect(screen.queryByTestId("speed-insights")).not.toBeInTheDocument();
  });

  it("keeps telemetry on the existing public product page", () => {
    usePathname.mockReturnValue("/work/trumpet-trainer");
    render(<ConditionalSpeedInsights />);
    expect(screen.getByTestId("speed-insights")).toBeInTheDocument();
  });

  it("omits telemetry only from the synthetic ACA review route", () => {
    usePathname.mockReturnValue("/admin/outreach/aca-review-qa");
    render(<ConditionalSpeedInsights />);
    expect(screen.queryByTestId("speed-insights")).not.toBeInTheDocument();
  });

  it("omits telemetry only from the historical merchandise fixture route", () => {
    usePathname.mockReturnValue("/admin/content/merchandise/historical-review");
    render(<ConditionalSpeedInsights />);
    expect(screen.queryByTestId("speed-insights")).not.toBeInTheDocument();
  });

  it.each(["/admin/content/merchandise", "/admin/content/merchandise/historical-review/other"])("keeps merchandise telemetry on %s", (pathname) => {
    usePathname.mockReturnValue(pathname);
    render(<ConditionalSpeedInsights />);
    expect(screen.getByTestId("speed-insights")).toBeInTheDocument();
  });

  it.each(["/admin/outreach", "/admin/outreach/aca-review-qa/other", "/admin/outreach/sms-consent-qa/other"])("preserves outreach telemetry on %s", (pathname) => {
    usePathname.mockReturnValue(pathname);
    render(<ConditionalSpeedInsights />);
    expect(screen.getByTestId("speed-insights")).toBeInTheDocument();
  });

  it.each(["/sms-opt-in", "/admin/outreach/sms-authorization-qa", "/admin/outreach/sms-consent-qa", "/admin/outreach/sms-invitation-control-qa"])("omits telemetry from private SMS review route %s", (pathname) => {
    usePathname.mockReturnValue(pathname);
    render(<ConditionalSpeedInsights />);
    expect(screen.queryByTestId("speed-insights")).not.toBeInTheDocument();
  });
});
