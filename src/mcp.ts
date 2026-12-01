import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { CanvasClient } from './canvas/client.js';
import { registerCourseTools } from './canvas/tools/courses.js';
import { registerAssignmentTools } from './canvas/tools/assignments.js';
import { registerSubmissionTools } from './canvas/tools/submissions.js';
import { registerModuleTools } from './canvas/tools/modules.js';
import { registerDiscussionTools } from './canvas/tools/discussions.js';
import { registerSearchTools } from './canvas/tools/search.js';
import { APP_NAME } from './pages.js';

/** Tools that change things in Canvas. Clients use these hints to ask the person before running them. */
const WRITE_TOOLS = new Set(['submit_assignment', 'upload_file', 'post_discussion_entry', 'reply_to_discussion']);

const DESCRIPTIONS: Record<string, string> = {
  list_courses: 'List the Canvas courses the user is enrolled in.',
  get_course: 'Get details for one course, optionally with its syllabus.',
  list_assignments: 'List assignments in a course, with optional filters (upcoming, overdue, ungraded...).',
  get_assignment: 'Get full details and instructions for one assignment, including its rubric.',
  get_rubric: 'Get the grading rubric for an assignment.',
  get_submission: "Get the user's submission for an assignment, with grade and instructor feedback.",
  submit_assignment: 'WRITE: submit text or a URL to an assignment on the user\'s behalf. Confirm with the user first.',
  upload_file: 'WRITE: upload a file to an assignment. Only submits it when submit_after_upload is true. Confirm with the user first.',
  list_modules: 'List the modules (units/weeks) of a course.',
  list_announcements: 'List recent course announcements.',
  list_discussions: 'List discussion topics in a course.',
  get_discussion_entries: 'Read the posts in a discussion topic.',
  post_discussion_entry: 'WRITE: post a new entry to a discussion, visible to the class. Confirm with the user first.',
  reply_to_discussion: 'WRITE: reply to a discussion post, visible to the class. Confirm with the user first.',
  find_assignments_by_due_date: 'Find assignments due within a date range.',
  get_upcoming_assignments: 'Get assignments due in the next N days.',
  get_overdue_assignments: 'Find past-due assignments that have not been submitted.',
  search_course_content: 'Search modules and assignments in a course by keyword.',
  get_all_upcoming_work: 'Get upcoming work across all of the user\'s courses.',
};

function annotationsFor(name: string): ToolAnnotations {
  const title = name.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
  return WRITE_TOOLS.has(name)
    ? { title, readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }
    : { title, readOnlyHint: true, openWorldHint: true };
}

export function buildMcpServer(client: CanvasClient, iconUrl: string): McpServer {
  const server = new McpServer(
    {
      name: 'canvas-bridge',
      title: APP_NAME,
      version: '1.0.0',
      icons: [{ src: iconUrl, mimeType: 'image/png', sizes: ['512x512'] }],
      description: 'Connector for Canvas LMS (independent; not affiliated with Instructure)',
    },
    {
      instructions:
        "Tools for the user's own Canvas LMS account. Read tools are safe to use freely. " +
        'Tools marked WRITE act in Canvas as the user (submitting work, posting to discussions): ' +
        'always show the user exactly what will be sent and get a clear yes before calling them.',
    },
  );

  // The Canvas tool modules register with server.tool(name, schema, handler).
  // Wrap it so every tool also gets a description and read/write annotations.
  const register = server.tool.bind(server) as (...args: unknown[]) => unknown;
  (server as unknown as { tool: (...args: unknown[]) => unknown }).tool = (name: unknown, schema: unknown, handler: unknown) =>
    register(name, DESCRIPTIONS[name as string] ?? String(name), schema, annotationsFor(name as string), handler);

  registerCourseTools(server, client);
  registerAssignmentTools(server, client);
  registerSubmissionTools(server, client);
  registerModuleTools(server, client);
  registerDiscussionTools(server, client);
  registerSearchTools(server, client);
  return server;
}
