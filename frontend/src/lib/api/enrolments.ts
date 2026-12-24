import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { type ArgumentTypes, client, type ExtractData } from "./client";
import useAuthStore from "../../store/AuthStore";

type CreateEnrolmentArgs = ArgumentTypes<
  typeof client.api.v0.enrolments.$post
>[0]["json"];

type UpdateEnrolmentArgs = ArgumentTypes<
  typeof client.api.v0.enrolments.update.$post
>[0]["json"];

export type EnrolmentsCursor = {
  enrolmentId: number;
} | null;

const currentUserId = () => useAuthStore.getState().user?.userId ?? null;

async function readErrorMessage(
  res: Pick<Response, "status" | "text">,
  fallback: string,
) {
  if (res.status >= 500) return fallback;
  const body = await res.text().catch(() => "");
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && "message" in parsed)
      return String(parsed.message);
  } catch {
    if (body) return body;
  }
  return fallback;
}

async function createEnrolment(args: CreateEnrolmentArgs) {
  const res = await client.api.v0.enrolments.$post({ json: args });
  if (!res.ok) {
    throw new Error(
      await readErrorMessage(
        res,
        "There was an issue creating your enrolment :( We'll look into it ASAP!",
      ),
    );
  }
  const result = await res.json();
  if (!result.enrolment) {
    throw new Error("Invalid response from server");
  }
  return result.enrolment;
}

export const useCreateEnrolmentMutation = (
  onError?: (message: string) => void,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createEnrolment,
    onSuccess: (enrolment) => {
      queryClient.setQueryData(
        getEnrolmentQueryOptions(enrolment.course).queryKey,
        enrolment,
      );
    },
    onError: (error, variables) => {
      queryClient.invalidateQueries({
        queryKey: getEnrolmentQueryOptions(variables.course).queryKey,
      });
      onError?.(error.message);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["enrolments"] }),
  });
};

async function getEnrolment(course: string) {
  const res = await client.api.v0.enrolments[":course"].$get({
    param: { course: course.toString() },
  });
  if (!res.ok) {
    throw new Error("Error getting enrolment");
  }
  const { enrolment } = await res.json();
  return enrolment ?? null;
}

export const getEnrolmentQueryOptions = (course: string) =>
  queryOptions({
    queryKey: ["enrolment", currentUserId(), course],
    queryFn: () => getEnrolment(course),
    enabled: currentUserId() !== null,
  });

async function getEnrolments(cursor?: number) {
  const res = await client.api.v0.enrolments.$get({
    query: cursor !== undefined ? { cursor: cursor.toString() } : {},
  });
  if (!res.ok) {
    throw new Error("Error getting enrolments");
  }
  const data = await res.json();
  return {
    enrolments: data.enrolments,
    nextCursor: data.nextCursor,
  };
}

export const getEnrolmentsInfiniteQueryOptions = () =>
  infiniteQueryOptions({
    queryKey: ["enrolments", "mine", currentUserId()],
    queryFn: ({ pageParam }) => getEnrolments(pageParam),
    enabled: currentUserId() !== null,
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

async function getAdminEnrolments(cursor?: number) {
  const res = await client.api.v0.enrolments.all.$get({
    query: cursor !== undefined ? { cursor: cursor.toString() } : {},
  });
  if (!res.ok) {
    throw new Error("Error getting all enrolments");
  }
  const data = await res.json();
  return {
    enrolments: data.enrolments,
    nextCursor: data.nextCursor,
  };
}

export const getAdminEnrolmentsInfiniteQueryOptions = () =>
  infiniteQueryOptions({
    queryKey: ["enrolments", "all", currentUserId()],
    queryFn: ({ pageParam }) => getAdminEnrolments(pageParam),
    enabled: currentUserId() !== null,
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

async function updateEnrolment(args: UpdateEnrolmentArgs) {
  const res = await client.api.v0.enrolments.update.$post({ json: args });
  if (!res.ok) {
    throw new Error(
      await readErrorMessage(res, "Error while updating enrolment"),
    );
  }
  return (await res.json()).enrolment;
}

export const useUpdateEnrolmentMutation = (
  onError?: (message: string) => void,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateEnrolment,
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: ["enrolments"],
      });
    },
    onError: (error) => {
      if (onError) {
        onError(error.message);
      }
    },
  });
};
