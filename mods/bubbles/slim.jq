# Keeps human and assistant text plus tool-call stubs; drops tool output, images and thinking.
select(.type == "user" or .type == "assistant")
| {type, isSidechain, isMeta, timestamp, message: {content: (.message.content
    | if type == "array" then map(select(.type == "text" or .type == "tool_use")
        | if .type == "tool_use" then {type, input: {description: .input.description}} else {type, text} end)
      else . end)}}
