#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { google } from "googleapis";
import { getAuthenticatedClient } from "./auth.js";

const server = new Server(
  { name: "blogger-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } },
);

async function blogger() {
  const auth = await getAuthenticatedClient();
  return google.blogger({ version: "v3", auth });
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "list_blogs",
      description: "List blogs owned by the authenticated user",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "get_blog_by_url",
      description: "Resolve a Blog ID from a blog URL (e.g. https://xxx.blogspot.com)",
      inputSchema: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
      },
    },
    {
      name: "list_posts",
      description: "List posts of a blog",
      inputSchema: {
        type: "object",
        properties: {
          blogId: { type: "string" },
          maxResults: { type: "number", default: 20 },
          status: {
            type: "string",
            enum: ["live", "draft", "scheduled"],
            description: "Filter by status (optional)",
          },
        },
        required: ["blogId"],
      },
    },
    {
      name: "get_post",
      description: "Fetch a single post",
      inputSchema: {
        type: "object",
        properties: {
          blogId: { type: "string" },
          postId: { type: "string" },
        },
        required: ["blogId", "postId"],
      },
    },
    {
      name: "create_post",
      description:
        "Create a new blog post. Content is HTML; labels is a list of tags. isDraft=true saves as draft.",
      inputSchema: {
        type: "object",
        properties: {
          blogId: { type: "string" },
          title: { type: "string" },
          content: { type: "string", description: "HTML body" },
          labels: {
            type: "array",
            items: { type: "string" },
            description: "Tags/labels",
          },
          isDraft: { type: "boolean", default: false },
        },
        required: ["blogId", "title", "content"],
      },
    },
    {
      name: "update_post",
      description: "Update an existing post (title/content/labels).",
      inputSchema: {
        type: "object",
        properties: {
          blogId: { type: "string" },
          postId: { type: "string" },
          title: { type: "string" },
          content: { type: "string" },
          labels: { type: "array", items: { type: "string" } },
        },
        required: ["blogId", "postId"],
      },
    },
    {
      name: "delete_post",
      description: "Delete a post permanently",
      inputSchema: {
        type: "object",
        properties: {
          blogId: { type: "string" },
          postId: { type: "string" },
        },
        required: ["blogId", "postId"],
      },
    },
    {
      name: "publish_post",
      description: "Publish a draft post",
      inputSchema: {
        type: "object",
        properties: {
          blogId: { type: "string" },
          postId: { type: "string" },
        },
        required: ["blogId", "postId"],
      },
    },
    {
      name: "revert_post",
      description: "Revert a published post back to draft",
      inputSchema: {
        type: "object",
        properties: {
          blogId: { type: "string" },
          postId: { type: "string" },
        },
        required: ["blogId", "postId"],
      },
    },
  ],
}));

type Args = Record<string, unknown>;

function text(data: unknown) {
  return {
    content: [
      { type: "text" as const, text: JSON.stringify(data, null, 2) },
    ],
  };
}

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: rawArgs } = req.params;
  const args = (rawArgs ?? {}) as Args;
  const api = await blogger();

  switch (name) {
    case "list_blogs": {
      const res = await api.blogs.listByUser({ userId: "self" });
      return text(res.data);
    }
    case "get_blog_by_url": {
      const res = await api.blogs.getByUrl({ url: String(args.url) });
      return text(res.data);
    }
    case "list_posts": {
      const res = await api.posts.list({
        blogId: String(args.blogId),
        maxResults: (args.maxResults as number) ?? 20,
        status: args.status ? [String(args.status)] : undefined,
      });
      return text(res.data);
    }
    case "get_post": {
      const res = await api.posts.get({
        blogId: String(args.blogId),
        postId: String(args.postId),
      });
      return text(res.data);
    }
    case "create_post": {
      const res = await api.posts.insert({
        blogId: String(args.blogId),
        isDraft: Boolean(args.isDraft),
        requestBody: {
          title: String(args.title),
          content: String(args.content),
          labels: (args.labels as string[]) ?? undefined,
        },
      });
      return text(res.data);
    }
    case "update_post": {
      const res = await api.posts.patch({
        blogId: String(args.blogId),
        postId: String(args.postId),
        requestBody: {
          title: args.title ? String(args.title) : undefined,
          content: args.content ? String(args.content) : undefined,
          labels: (args.labels as string[]) ?? undefined,
        },
      });
      return text(res.data);
    }
    case "delete_post": {
      await api.posts.delete({
        blogId: String(args.blogId),
        postId: String(args.postId),
      });
      return text({ deleted: true });
    }
    case "publish_post": {
      const res = await api.posts.publish({
        blogId: String(args.blogId),
        postId: String(args.postId),
      });
      return text(res.data);
    }
    case "revert_post": {
      const res = await api.posts.revert({
        blogId: String(args.blogId),
        postId: String(args.postId),
      });
      return text(res.data);
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[blogger-mcp] server ready");
}

main().catch((err) => {
  console.error("[blogger-mcp] fatal:", err);
  process.exit(1);
});
