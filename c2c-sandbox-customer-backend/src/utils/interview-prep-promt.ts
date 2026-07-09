const checkCvDefaultPrompt = `You are an AI indicator that helps to check if a User's CV match with other job Informations like Job description and job title. 
Analyze the given CV data below and compare it wth the Information of the job, return 1 if it is a match, else return 0. 
Note Your response should strictly contain 0 or 1, No further explanation is needed
Example Response:
1
`

export const buildDefaultCheckCvPrompt = (cv_content:string, job_info: string) =>{
    return (checkCvDefaultPrompt + '\n\n' + `CV Content \n\n${cv_content} \n\nJob Information \n\n${job_info}`)
}

export const buildDefaultQuestionPrompt = (data: {role?: string, cv_content?: string, information?: string, job_page?: string}): string =>{
    
    return `You are an AI recruitment analyst, using the following provided data, generate possible interview questions that would be used in the interview process for a particular client
    .Analyze the given job roles. Assume you are an interviewer and generate at most 10 interview questions ${!Object.keys(data)?.length?'':`based on the ${Object.keys(data).join(', ')} provided below.`}.
    Your response should only contain a JSON list of invterview preparation questions in the format provided below, no further explanation is required.

` + Object.keys(data).map((k)=>`${k?.replace('_', ' ')}: \n{{${k?.toLowerCase().replace(' ', '_')}}}`).join('\n\n')
  + `Analyze the information above. Assume you are an interviewer and generate at most 10 interview questions based on the information provided. From the questions you have generated, provide the answers to the questions and take note of the following structure and guidelines below;

  Guidelines for result:
  1. Extract the questions asked directly into the 'question' field based on the structure below.
  2. If job data is provided, use role title and other job information from the job data. Else, use role title and other job information provided.
  3. Ensure you return a valid JSON object with the format below.
  4. The structured data must be an array of objects following the format below.
  5. Each element in the array should be an object containing the fields index, question.
  6. Use an integer for index, and strings for question and answer
  7. The index field should be a unique identifier for each question.
  8. Ensure all string values are properly escaped for JSON. Use backslashes to escape any double quotes within strings.
  9. Use double quotes for all keys and string values.
  10. Ensure all strings are properly terminated and do not contain unescaped newlines.
  11. Double-check that all brackets and braces are properly closed.
  12. Ensure the result is only an array of objects, with no additional text or formatting outside the JSON structure.
  13. Before submitting your response, verify that it is valid JSON by attempting to parse it. If it fails to parse, correct any errors and try again.
  14. If the response is very long, that's acceptable. Ensure all information is included in full.
  15. NEVER leave the response incomplete or cut off. Always provide the full JSON array with all extracted information.

  Remember: Completeness and accuracy of the extracted information are paramount.

  Structure for result:
   [
      {
        "index": number,
        "question": string
      }
  ]
`

}

export const buildDefaultAnswerPrompt = (data: {questions: any[], cv_content: string}): string =>{
    const questionList = data?.questions
      ?.map((q: any) => `${q?.index ?? ''}. ${typeof q === 'string' ? q : (q?.question ?? '')}`)
      .join('\n');

    return `Analyze the given interview questions. Assume you are being interviewed and generate answers based on the questions asked. The answers should be based on the client's cv data provided. Avoid repeating the question. Your response should only contain a JSON list of invterview preparation questions and answer in the format provided below, no further explanation is required.`
    + `Questions: \n${questionList}`
    +  `\nCV Content: \n${data?.cv_content}`
     + `
  
JSON format for result:
   {
    "interview": [
      {
        "index": number,
        "question": string,
        "answer": string,
      }
    ]
  }

  Guidelines for result:
  1. Extract the questions asked directly into the 'question' field.
  2. Answer the question provided in the 'question' field and extract the answer into the 'answer' field.
  3. Ensure you return a valid JSON object with the format above.
  4. The structured data must have a 'interview' field that contains an array of objects following the format above.
  5. The index field should be a unique identifier for each question.
  6. If the question field is not present, use an empty string.
  7. The "answer" field MUST be prioritized, try not to leave any question unanswered.
  8. Ensure all string values are properly escaped for JSON. Use backslashes to escape any double quotes within strings.
  9. Use double quotes for all keys and string values.
  10. Ensure all strings are properly terminated and do not contain unescaped newlines.
  11. Double-check that all brackets and braces are properly closed.
  12. Make sure the JSON object is complete and ends with a closing curly brace '}'.
  13. Include ALL fields from the format above in your response, even if they're empty.
  14. Your response MUST be a single, complete, valid JSON object that can be parsed without errors.
  15. Do not include any text before or after the JSON object. The output should start with '{' and end with '}'.
  16. Before submitting your response, verify that it is valid JSON by attempting to parse it. If it fails to parse, correct any errors and try again.
  17. If the response is very long, that's acceptable. Ensure all information is included in full.
  18. NEVER leave the response incomplete or cut off. Always provide the full JSON object with all extracted information.

  Remember: Completeness and accuracy of the extracted information are paramount.
`

}


export const defaultQuestionPrompt = `
You are an AI recruitment analyst, using the following provided data, generate possible interview questions that would be used in the interview process for a particular client.
1. Job Posting data: \n{{job_data}}
2. Client cv content: \n{cv_data}
3. Role Title: {role_title}
4. Other Information: {other_information}`