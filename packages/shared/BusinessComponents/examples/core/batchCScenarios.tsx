import { type ComponentType, createElement } from "react";
import type { BusinessDataState } from "../../contracts";
import { AgentPanel } from "../../core/AgentPanel";
import { AppStudioView } from "../../core/AppStudioView";
import { ChatView } from "../../core/ChatView";
import { CodeEditorView } from "../../core/CodeEditorView";
import { CommandCenterView } from "../../core/CommandCenterView";
import { ContactView } from "../../core/ContactView";
import { EmailView } from "../../core/EmailView";
import { FileManagerView } from "../../core/FileManagerView";
import { LoginView } from "../../core/LoginView";
import { LogView } from "../../core/LogView";
import { NotificationView } from "../../core/NotificationView";
import { ObjectManagerView } from "../../core/ObjectManagerView";
import { PermissionView } from "../../core/PermissionView";
import { ProfileView } from "../../core/ProfileView";
import { RichTextView } from "../../core/RichTextView";
import { RoleManagerView } from "../../core/RoleManagerView";
import { SandboxedEmbedView } from "../../core/SandboxedEmbedView";
import { SettingsView } from "../../core/SettingsView";
import { SocialFeedView } from "../../core/SocialFeedView";
import { WizardView } from "../../core/WizardView";

const ready = { status: "ready" } as const;
const readOnly = {
	canCreate: false,
	canUpdate: false,
	canDelete: false,
} as const;
const appearance = {
	variant: "workspace",
	surface: "outlined",
	density: "comfortable",
} as const;

export interface BatchCExampleProps {
	readonly state?: BusinessDataState;
}

function scenario<TProps extends { readonly state: BusinessDataState }>(
	Component: ComponentType<TProps>,
	props: TProps,
) {
	return function Example({ state = props.state }: BatchCExampleProps) {
		return createElement(Component, { ...props, state });
	};
}

export const ObjectManagerViewExample = scenario(ObjectManagerView, {
	records: [
		{
			id: "work-order",
			values: {
				title: "Work order",
				apiName: "work_order",
				fieldCount: 18,
				relationCount: 4,
				status: "active",
			},
		},
	],
	state: ready,
	labels: { title: "Object definitions" },
	permissions: readOnly,
	appearance,
});

export const RoleManagerViewExample = scenario(RoleManagerView, {
	records: [
		{
			id: "dispatcher",
			values: {
				title: "Dispatcher",
				scope: "work-orders",
				effect: "grant",
				revision: "role-r4",
			},
		},
	],
	state: ready,
	labels: { title: "Roles" },
	permissions: readOnly,
	appearance,
});

export const AppStudioViewExample = scenario(AppStudioView, {
	records: [
		{
			id: "operations",
			values: {
				title: "Operations",
				kind: "navigation",
				parentId: null,
				route: "/operations",
				order: 1,
			},
		},
	],
	state: ready,
	labels: { title: "App composition" },
	permissions: readOnly,
	appearance,
});

export const SandboxedEmbedViewExample = scenario(SandboxedEmbedView, {
	records: [],
	state: ready,
	labels: { title: "Trusted previews" },
	permissions: readOnly,
	appearance,
	sources: [
		{
			id: "host-preview",
			kind: "trusted-reference",
			title: "Host preview",
			description: "Opaque host-issued source reference.",
		},
	],
});

export const AgentPanelExample = scenario(AgentPanel, {
	records: [
		{
			id: "agent-1",
			values: {
				content: "Checking schedule conflicts",
				role: "agent",
				status: "running",
				toolName: "",
			},
		},
	],
	state: ready,
	labels: { title: "Agent activity" },
	permissions: readOnly,
	appearance,
});

export const ChatViewExample = scenario(ChatView, {
	records: [
		{
			id: "message-1",
			values: {
				content: "The schedule is ready for review.",
				sender: "Operations assistant",
				status: "sent",
				timestamp: "09:30",
			},
		},
	],
	state: ready,
	labels: { title: "Messages" },
	permissions: readOnly,
	appearance,
	value: "",
	draftMessageId: "draft-example",
});

export const CodeEditorViewExample = scenario(CodeEditorView, {
	records: [
		{
			id: "source-1",
			values: {
				title: "Validation rule",
				language: "TypeScript",
				revision: "source-r2",
			},
		},
	],
	state: ready,
	labels: { title: "Source editor" },
	permissions: readOnly,
	appearance,
	value: "export const valid = true;",
});

export const ContactViewExample = scenario(ContactView, {
	records: [
		{
			id: "contact-1",
			values: {
				displayName: "Alex Morgan",
				organization: "Northwind Services",
				role: "Operations lead",
				email: "alex@example.invalid",
				phone: "+1 555 0100",
			},
		},
	],
	state: ready,
	labels: { title: "Contacts" },
	permissions: readOnly,
	appearance,
});

export const EmailViewExample = scenario(EmailView, {
	records: [
		{
			id: "email-1",
			values: {
				subject: "Schedule confirmed",
				sender: "Operations",
				preview: "The requested service window is confirmed.",
				status: "unread",
			},
		},
	],
	state: ready,
	labels: { title: "Email" },
	permissions: readOnly,
	appearance,
});

export const FileManagerViewExample = scenario(FileManagerView, {
	records: [
		{
			id: "file-1",
			values: {
				name: "inspection-summary.pdf",
				mediaType: "application/pdf",
				size: 240_000,
				modifiedAt: "2026-08-05",
				kind: "file",
			},
		},
	],
	state: ready,
	labels: { title: "Files" },
	permissions: readOnly,
	appearance,
});

export const LogViewExample = scenario(LogView, {
	records: [
		{
			id: "event-1",
			values: {
				title: "Schedule updated",
				timestamp: "09:31",
				severity: "info",
				detail: "Host accepted the requested window.",
			},
		},
	],
	state: ready,
	labels: { title: "Events" },
	permissions: readOnly,
	appearance,
});

export const CommandCenterViewExample = scenario(CommandCenterView, {
	records: [
		{
			id: "refresh-schedule",
			values: {
				title: "Refresh schedule",
				description: "Request a host-side schedule refresh.",
				category: "Scheduling",
				status: "available",
			},
		},
	],
	state: ready,
	labels: { title: "Commands" },
	permissions: readOnly,
	appearance,
});

export const LoginViewExample = scenario(LoginView, {
	records: [
		{
			id: "company-sso",
			values: {
				title: "Company SSO",
				kind: "sso",
				hint: "Use your organization identity.",
			},
		},
	],
	state: ready,
	labels: { title: "Sign in" },
	permissions: readOnly,
	appearance,
	selectedProviderId: "company-sso",
	credential: "",
});

export const NotificationViewExample = scenario(NotificationView, {
	records: [
		{
			id: "notification-1",
			values: {
				title: "Approval requested",
				detail: "A schedule change is waiting for review.",
				timestamp: "09:32",
				read: false,
			},
		},
	],
	state: ready,
	labels: { title: "Notifications" },
	permissions: readOnly,
	appearance,
});

export const PermissionViewExample = scenario(PermissionView, {
	records: [
		{
			id: "grant-1",
			values: {
				title: "Edit schedules",
				subjectId: "dispatcher",
				resource: "schedule",
				effect: "grant",
				revision: "grant-r3",
			},
		},
	],
	state: ready,
	labels: { title: "Permissions" },
	permissions: readOnly,
	appearance,
});

export const ProfileViewExample = scenario(ProfileView, {
	records: [
		{
			id: "profile-1",
			values: {
				displayName: "Alex Morgan",
				headline: "Operations lead",
				locale: "en-US",
				timezone: "America/Chicago",
				status: "active",
			},
		},
	],
	state: ready,
	labels: { title: "Profiles" },
	permissions: readOnly,
	appearance,
});

export const RichTextViewExample = scenario(RichTextView, {
	records: [
		{
			id: "document-1",
			values: {
				title: "Service summary",
				format: "markdown",
				revision: "document-r2",
			},
		},
	],
	state: ready,
	labels: { title: "Document" },
	permissions: readOnly,
	appearance,
	value: "## Service summary",
});

export const SettingsViewExample = scenario(SettingsView, {
	records: [
		{
			id: "max-capacity",
			values: {
				title: "Maximum capacity",
				description: "Maximum assignments per window.",
				valueType: "number",
				revision: "setting-r5",
			},
		},
	],
	state: ready,
	labels: { title: "Settings" },
	permissions: readOnly,
	appearance,
	values: { "max-capacity": 8 },
});

export const SocialFeedViewExample = scenario(SocialFeedView, {
	records: [
		{
			id: "post-1",
			values: {
				author: "Field team",
				content: "Inspection complete.",
				timestamp: "09:34",
				reactionCount: 3,
			},
		},
	],
	state: ready,
	labels: { title: "Feed" },
	permissions: readOnly,
	appearance,
	composerValue: "",
});

export const WizardViewExample = scenario(WizardView, {
	records: [
		{
			id: "details",
			values: {
				title: "Details",
				description: "Enter the required service details.",
				order: 1,
			},
		},
	],
	state: ready,
	labels: { title: "Steps" },
	permissions: readOnly,
	appearance,
	currentStepId: "details",
	validation: { details: { valid: true } },
});
