; Tauri runs APP_ASSOCIATE between the install hooks and APP_UNASSOCIATE between the uninstall
; hooks. Both macros write without looking: the first one also saves FreeMD itself as the class
; to go back to, the second one also takes back an extension that belongs to another app by then.

!define FILE_CLASS "FreeMD.Markdown"
!define BACKUP_VALUE "${FILE_CLASS}_backup"
!define MD_KEY "Software\Classes\.md"
!define MARKDOWN_KEY "Software\Classes\.markdown"

Var MdClass
Var MarkdownClass

; The class the extension has without FreeMD, empty if there is none
!macro READ_OTHER_CLASS ROOT KEY RESULT
  ReadRegStr ${RESULT} ${ROOT} "${KEY}" ""
  ${If} ${RESULT} == "${FILE_CLASS}"
    ReadRegStr ${RESULT} ${ROOT} "${KEY}" "${BACKUP_VALUE}"
  ${EndIf}
  ; An installer without these hooks can have saved FreeMD itself
  ${If} ${RESULT} == "${FILE_CLASS}"
    StrCpy ${RESULT} ""
  ${EndIf}
!macroend

; APP_UNASSOCIATE writes an empty class when there is nothing to go back to
!macro CLEAN_EXTENSION ROOT KEY
  DeleteRegValue ${ROOT} "${KEY}" "${BACKUP_VALUE}"
  ReadRegStr $R0 ${ROOT} "${KEY}" ""
  ${If} $R0 == ""
    DeleteRegValue ${ROOT} "${KEY}" ""
  ${EndIf}
  DeleteRegKey /ifnosubkeys /ifnovalues ${ROOT} "${KEY}"
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro READ_OTHER_CLASS SHCTX "${MD_KEY}" $MdClass
  !insertmacro READ_OTHER_CLASS SHCTX "${MARKDOWN_KEY}" $MarkdownClass
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${MD_KEY}" "${BACKUP_VALUE}" $MdClass
  WriteRegStr SHCTX "${MARKDOWN_KEY}" "${BACKUP_VALUE}" $MarkdownClass
  ; ${U+00E7} is the c with a cedilla, in any encoding this file is read with
  WriteRegStr SHCTX "Software\Classes\${FILE_CLASS}\shell\open" "" "FreeMD ile a${U+00E7}"
  !insertmacro UPDATEFILEASSOC
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro READ_OTHER_CLASS SHCTX "${MD_KEY}" $MdClass
  !insertmacro READ_OTHER_CLASS SHCTX "${MARKDOWN_KEY}" $MarkdownClass
  ; APP_UNASSOCIATE goes back to the saved class
  WriteRegStr SHCTX "${MD_KEY}" "${BACKUP_VALUE}" $MdClass
  WriteRegStr SHCTX "${MARKDOWN_KEY}" "${BACKUP_VALUE}" $MarkdownClass
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro CLEAN_EXTENSION SHCTX "${MD_KEY}"
  !insertmacro CLEAN_EXTENSION SHCTX "${MARKDOWN_KEY}"
  !insertmacro UPDATEFILEASSOC
!macroend
