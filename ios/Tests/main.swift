import Foundation

let binding = UUID().uuidString.lowercased()
let chat = UUID().uuidString.lowercased()
let event = UUID().uuidString.lowercased()
var data: [AnyHashable:Any] = ["binding":binding,"conversation":chat,"event":event,"kind":"call","expires":1045]
precondition(StudyNotice(data,binding:"") == nil)
precondition(StudyNotice(data,binding:UUID().uuidString.lowercased()) == nil)
let call = StudyNotice(data,binding:binding)!
precondition(call.route(at:1000) == ["chat":chat,"call":event])
precondition(call.route(at:1045) == ["chat":chat])
data["kind"] = "ended"
precondition(StudyNotice(data,binding:binding)!.route(at:1000) == nil)
data["kind"] = "message"
precondition(StudyNotice(data,binding:binding)!.route(at:1000) == ["chat":chat])
data["conversation"] = "https://example.invalid"
precondition(StudyNotice(data,binding:binding) == nil)
print("Apple notification routing passed")

let account = UUID().uuidString.lowercased()
var voice:[AnyHashable:Any] = ["binding":binding,"conversation":chat,"event":event,"kind":"call","expires":1045,"direct":true]
func incoming(_ time:Double) -> StudyCallState? { StudyCallState(voice,owner:account,binding:binding,now:time) }
precondition(incoming(1045) == nil)
var state = incoming(1000)!
precondition(state.canRecover(owner:account,event:event,locked:false,busy:false,now:1008))
precondition(!state.canRecover(owner:account,event:event,locked:true,busy:false,now:1008))
precondition(!state.canRecover(owner:account,event:event,locked:false,busy:true,now:1008))
precondition(!state.canRecover(owner:"other",event:event,locked:false,busy:false,now:1008))
precondition(!state.canRecover(owner:account,event:"other",locked:false,busy:false,now:1008))
precondition(!state.canRecover(owner:account,event:event,locked:false,busy:false,now:1045))
precondition(!state.transition(.joining,at:1001))
precondition(state.transition(.checking,at:1001))
precondition(!state.canRecover(owner:account,event:event,locked:false,busy:false,now:1008))
print("CallKit timeout recovery gates passed")
precondition(!state.transition(.checking,at:1001))
precondition(state.transition(.awaitingAudio,at:1002))
precondition(!state.permits(owner:account,event:event,locked:false,now:1002))
precondition(state.transition(.joining,at:1003))
precondition(!state.permits(owner:account,event:event,locked:true,now:1003))
precondition(!state.permits(owner:"other",event:event,locked:false,now:1003))
precondition(!state.permits(owner:account,event:event,locked:false,now:1046))
precondition(state.permits(owner:account,event:event,locked:false,now:1004))
precondition(state.transition(.connected,at:1005))
precondition(!state.transition(.joining,at:1006))
voice["direct"] = false
precondition(incoming(1000) == nil)
voice["direct"] = true
voice["kind"] = "ended"
precondition(incoming(1000) == nil)
print("CallKit invitation and answer state checks passed")

var completions = 0
let reply = StudyCallReport { completions += 1 }
precondition(!reply.finished)
reply.complete()
reply.complete()
precondition(reply.finished && completions == 1)
print("CallKit one-shot completion passed")
