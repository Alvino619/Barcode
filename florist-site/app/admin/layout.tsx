import { redirect } from "next/navigation";
import { workflowSessionScope } from "@/server/workflow-session";
import { logoutAction } from "../login/actions";
import { AdminShell } from "./shell";
import { WorkflowProvider } from "./workflow";
import "./admin.css";

export const dynamic = "force-dynamic";
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const scope = await workflowSessionScope();
  if (!scope) redirect("/login");
  return <div className="admin-context"><WorkflowProvider scope={scope}><AdminShell logout={<form action={logoutAction} data-workflow-logout><button type="submit" className="admin-logout">Keluar <span aria-hidden="true">↗</span></button></form>}>{children}</AdminShell></WorkflowProvider></div>;
}
