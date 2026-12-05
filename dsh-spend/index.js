/** Host half of the session-spend bundle.
 *
 * The feature is Client-only: the pill renders in the Web UI composer dock and
 * prices the session's existing `tokenUsage` projection, so no Host row and no
 * session event is added. Kept empty on purpose (a bundle patch must name a
 * package that can be activated).
 */
export function apply() {}
