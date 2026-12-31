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
