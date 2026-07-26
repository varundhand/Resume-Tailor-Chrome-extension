// This fixture is a trimmed copy of a REAL user resume that triggered
// production "N unclosed braces" structural-validation failures. It's
// embedded via JSON.stringify (not a template literal) specifically to
// avoid manually re-escaping ~200 lines of LaTeX backslashes by hand —
// that transcription risk is exactly the kind of subtle bug this file
// exists to catch in the actual extraction code, so it shouldn't also be
// a risk in the test fixture itself.
import { describe, expect, it } from "vitest";
import { extractBullets, reconstructWithBullets } from "./bulletExtractor.js";
import {
  extractHeaderLine,
  extractSkillRows,
  extractSummary,
  resolveHeaderText,
  buildHeaderReplacement,
  buildSkillRowReplacement,
  applyFieldReplacements,
} from "./fieldExtractor.js";
import { validateStructure } from "./structuralValidator.js";

const REAL_RESUME_TEX = "\\documentclass[10pt]{article}\n\\usepackage[a4paper,bottom = 0.3in,left = 0.5in,right = 0.5in,top = .4cm]{geometry}\n\\usepackage{graphicx}\n\\usepackage{amsmath}\n\\usepackage{array}\n\\usepackage{enumitem}\n\\usepackage{wrapfig}\n\\usepackage{microtype}\n\\usepackage{titlesec}\n\\usepackage{graphicx}\n\\usepackage{booktabs}\n\\usepackage{url}\n\\usepackage{enumitem}\n\\usepackage{palatino}\n\\usepackage{tabularx}\n\\fontfamily{SansSerif}\n\\usepackage{fontawesome5}\n\\usepackage[hidelinks]{hyperref}\n\\usepackage{textcomp}\n\n\\usepackage{verbatim}\n\\usepackage{makecell}\n\\usepackage{pbox}\n\n%for color\n\\usepackage[usenames, dvipsnames]{color}\n\\definecolor{myblue}{RGB}{10,0,254}\n\n% Adjusting the margins\n\\enlargethispage{6\\baselineskip} % you can adjust the number based on your content's fit in the page\n\n\\newcommand{\\xfilll}[2][1ex]{\n\\dimen0=#2\\advance\\dimen0 by #1\n\\leaders\\hrule height \\dimen0 depth -#1\\hfill}\n\\titleformat{\\section}{\\large\\scshape\\raggedright}{}{0em}{}\n\\renewcommand\\labelitemi{\\raisebox{0.4ex}{\\tiny$\\bullet$}}\n\\renewcommand{\\labelitemii}{$\\cdot$}\n\\pagenumbering{gobble}\n\n\n\\usepackage[T1]{fontenc}\n\\usepackage\n%[ansinew]\n[utf8]\n{inputenc}\n\n\\usepackage{color}\n\\definecolor{mygrey}{gray}{0.99}\n\\textheight=10in\n\\raggedbottom\n\n\\setlength{\\tabcolsep}{0in}\n\\newcommand{\\isep}{-2 pt}\n\\newcommand{\\lsep}{-0.5cm}\n\\newcommand{\\psep}{-0.6cm}\n\\renewcommand{\\labelitemii}{$\\circ$}\n\n\\pagestyle{empty}\n%-----------------------------------------------------------\n%Custom commands\n\\newcommand{\\resitem}[1]{\\item[{\\color[RGB]{10,0,254}$\\bullet$}] #1 \\vspace{-2pt}}\n\\newcommand{\\resheading}[1]{{\\small \\colorbox{mygrey}{\\begin{minipage}{0.99\\textwidth}{\\textbf{#1 \\vphantom{p\\^{E}}}}\\end{minipage}}}}\n\\newcommand{\\ressubheading}[3]{\n\\begin{tabular*}{8.62in}{l @{\\extracolsep{\\fill}} r}\n    \\textsc{{\\textbf{#1}}} & \\textsc{\\textit{[#2]}} \\\\\n\\end{tabular*}\\vspace{-8pt}}\n\n\n\\begin{document}\n\\begin{table}\n    \\begin{center}\n    {\\Huge \\scshape Varun Dhand} \\\\ \\vspace{1pt}\n    SOFTWARE ENGINEER $|$ FULL STACK $\\cdot$ TYPESCRIPT $\\cdot$ REACT $\\cdot$ NODE.JS $\\cdot$ REST APIs\\\\ \\vspace{1pt}\n    \\small \\raisebox{-0.1\\height}\\faPhone\\ +1 6047710977  ~ \\href{mailto:varundhand77@gmail.com}{\\raisebox{-0.2\\height}\\faEnvelope\\  \\underline{varundhand77@gmail.com }} ~ \n    \\href{https://linkedin.com/in/varundhand}{\\raisebox{-0.2\\height}\\faLinkedin\\ \\underline{/varundhand}}  ~\n    \\href{https://github.com/varundhand}{\\raisebox{-0.2\\height}\\faGithub\\ \\underline{/varundhand}} ~\n    \\href{https://varundhand.netlify.app}{\\raisebox{-0.2\\height}\\faGlobe\\ \\underline{https://varundhand.netlify.app}}\n    \\vspace{-8pt}\n\\end{center}\n\\end{table}    \n\n\\setlength{\\tabcolsep}{15pt} % decrease the value if the content is overfitting\n\\begin{table}\n\\centering\n\\begin{tabular}{lllll}\n\\toprule\n\\textbf{Education} & \\textbf{Institute}   & \\textbf{Year}     \\\\ \n\\toprule\nComputer and Information Systems PBD & Douglas College & 2025-2027 \\\\ \nDiploma in Programming & IIT Madras & 2024-2026 \\\\ \n\\bottomrule \\\\[-0.75cm]\n\\end{tabular}\n\\end{table}\n\\vspace{-12pt}\n\n\\section*{{\\LARGE \\color{myblue}Professional Experience}\\xfilll[0pt]{0.5pt}}\n\\vspace{-15pt}\n\\vspace{1.5mm}\n\n\\textbf{\\large Teaching Assistant}| \\normalfont{Douglas College } \\hfill { \\small Apr 2026 - Present}\n\\vspace{.6mm}\n\\\\[-0.4cm]\n\\\\[-0.6cm]    \n    \\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n    \n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Support \\textbf{Computer and Information Systems} students with programming assignments, debugging, and core CS concepts, demonstrating strong \\textbf{analytical and problem-solving skills} to troubleshoot complex technical issues.\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Author and maintain \\textbf{clear technical documentation} and step-by-step guides, ensuring new concepts and workflows are easy to understand and maintain for students at all skill levels.\n\n\n\\end{itemize}\n\\textbf{\\large Open Source Contributor}| \\normalfont{Social (Formerly Script Foundation)} \\hfill { \\small Apr 2024 - Nov 2025}\n\\\\[-0.4cm]\n\\vspace{.6mm}\n\\\\[-0.6cm]    \n    \\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n    \n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Supported the development of \\textbf{new features from initial design through implementation} using \\textbf{React, TypeScript, and Node.js}, working under guidance from senior contributors to deliver high-quality, production-ready code.\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Wrote, tested, and debugged \\textbf{full-stack code} to ensure software quality, participated in \\textbf{code reviews}, and helped maintain coding standards across Agile workflows using Git version control.\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Collaborated with \\textbf{cross-functional team members} to translate requirements into technical solutions, documented new features and enhancements, and stayed current with emerging tools and technologies.\n\n\n\\end{itemize}\n \\textbf{\\large Data Analyst Intern}| \\normalfont{Evoit Private Limited} \\hfill { \\small Jan 2024 - Apr 2024}\n\\\\[-0.4cm]\n\\vspace{.6mm}\n\\\\[-0.6cm]    \n    \\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n    \n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Designed and deployed \\textbf{ETL pipelines and REST API integrations} using Python and SQL, applying strong attention to detail to ensure data accuracy and consistency across automated workflows.\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Built \\textbf{Flask-based REST APIs} and reporting tools, documenting implemented features clearly and collaborating with stakeholders to translate business requirements into technical solutions.\n\n\\end{itemize}\n         \n\\vspace{-20pt}\n\n\\section*{{\\LARGE \\color{myblue}Technical Skills}\\xfilll[0pt]{0.5pt}}\n\n\\vspace{-22pt}\n\\setlength{\\tabcolsep}{2pt}\n\\begin{table}[h]\n\n\\begin{tabular}{ll}\n\\textbf{Languages} & TypeScript, JavaScript (ES6+), Python, Java, C\\#, SQL, Bash, C++, HTML5 \\\\\n\\textbf{Full Stack} & React, Next.js, Node.js, Express.js, Redux Toolkit, CSS3, Tailwind, REST APIs, Vite, Webpack \\\\\n\\textbf{Testing \\& Quality} & Unit Testing, Integration Testing, TDD, Code Review, Debugging, Defect Tracking, Jest \\\\\n\\textbf{Backend} & Django, Flask, Microservices, RESTful APIs, GraphQL, Authentication, JWT \\\\\n\\textbf{Databases} & PostgreSQL, MySQL, MongoDB, Redis, SQL, NoSQL, ETL Pipelines, Data Modeling \\\\\n\\textbf{Cloud \\& DevOps} & AWS (EC2, S3, RDS), Google Cloud, Azure, Docker, Git, GitHub Actions, CI/CD, Linux \\\\\n\\textbf{Version Control \\& Agile} & Git, GitHub, Branching Strategies, Pull Requests, Agile/Scrum, Sprint Planning \\\\\n\\textbf{AI \\& Developer Tools} & Claude, GitHub Copilot, Cursor, Windsurf, MCP, AI Prompting, AI-assisted Development \\\\\n\\textbf{Tools \\& Soft Skills} & Jira, Confluence, Postman, VS Code, IntelliJ, Figma, Attention to Detail, Ownership\n\\end{tabular}\n\\end{table}\n\n\\vspace{-25pt}\n\n\\section*{{ \\LARGE \\color{myblue} Projects}\\xfilll[0pt]{0.5pt}}\n\\vspace{-13pt}\n\\vspace{1.2mm}\n\n\n\\textbf{\\large Blinkr (Eye Wellness \\& Productivity App)}| \\normalfont{Electron, React, TypeScript} \\hfill{{\\href{https://blinkr-web.netlify.app/}{\\underline{Project Link} }} \n\\\\[-15pt]\n\\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Built a cross-platform \\textbf{Electron desktop app} from \\textbf{initial design through implementation} using React and TypeScript, writing and debugging code, conducting \\textbf{automated testing}, and maintaining feature documentation throughout.\n\n\n\n\n\\end{itemize}     \n\\textbf{\\large Chat App}| \\normalfont{React, Appwrite, Redux-toolkit, Vite} \\hfill {{\\href{https://chatroom-webapp.netlify.app/}{\\underline{Project Link} }}\n\\\\[-15pt]\n    \\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n    \n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Developed a \\textbf{real-time full-stack SPA} with React and Redux Toolkit, implementing \\textbf{Node.js-based API communication}, secure authentication, and unit-tested data workflows for live message synchronization.\n    \n    \\end{itemize} \n\\textbf{\\large Compresso (Article Summarizer App)}| \\normalfont{React, RapidApi, RTK Query, Tailwind} \\hfill {{\\href{https://compresso.netlify.app/}{\\underline{Project Link} }} \n\\\\[-15pt]\n\\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Built a \\textbf{web application} consuming third-party \\textbf{REST APIs} via RTK Query, writing clean TypeScript code with strong attention to detail to deliver fast, reliable article summarization.\n\n\\end{itemize} \n\\textbf{\\large Vehicle Parking App}| \\normalfont{Vue 3, Python, Flask, SQLite, Redis, Celery} \\hfill {{\\href{https://github.com/varundhand/Vehicle-Parking-App}{\\underline{Project Link} }}\n\\\\[-15pt]\n\\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Developed a \\textbf{microservice-based application} in Python/Flask with REST API endpoints, PostgreSQL and Redis integration, and \\textbf{automated integration tests} validating end-to-end transactional workflows.\n\n\n\\end{itemize}     \n\\vspace{-12pt}\n\n\\section*{{\\LARGE \\color{myblue} Certifications}\\xfilll[0pt]{0.25pt}}\n\\vspace{-14pt}\n\\vspace{.5mm}\n\n\\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent GitHub Copilot | Microsoft\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Introduction to Back-End Development | Meta Inc.\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent Python Django - Complete Course | Udemy\n\n\n\n\\end{itemize}\n\n\\vspace{-15pt}\n\\section*{{\\LARGE \\color{myblue}Achievements }\\xfilll[0pt]{0.5pt}}\n\\vspace{-10pt}\n\n\\begin{itemize}[itemsep = -0.75 mm, leftmargin=*]\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent \\textbf{Smart India Hackathon 2023 Winner }\n\\item[{\\color[RGB]{10,0,254}$\\bullet$}] \\noindent \\textbf{HackSquad 2023 Winner} (Ranked top 0.5\\% out of 2000+ teams)\\\n\\end{itemize}\n\n\n\\end{document}\n";

describe("real resume fixture (regression)", () => {
  it("a literal no-op passes validateStructure despite the base document's own non-zero brace balance", () => {
    // This template's Project section headings ("\hfill{{\href{...}
    // {\underline{Project Link} }}") leave a non-zero raw brace count
    // even though the document compiles fine for the user — asserting
    // this passes guards the fix in structuralValidator.js that compares
    // brace balance RELATIVE to the input, not against an absolute zero.
    const result = validateStructure(REAL_RESUME_TEX, REAL_RESUME_TEX);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("extracts every top-level bullet with its full nested-bracket marker intact and internally balanced", () => {
    const bullets = extractBullets(REAL_RESUME_TEX);
    expect(bullets.length).toBeGreaterThan(10);
    for (const b of bullets) {
      expect(b.prefix).toMatch(/^\\item\[\{\\color\[RGB\]\{10,0,254\}\$\\bullet\$\}\]$/);
    }
  });

  it("finds the header title/tech-stack line", () => {
    const header = extractHeaderLine(REAL_RESUME_TEX);
    expect(header).not.toBeNull();
    expect(header.text).toContain("SOFTWARE ENGINEER");
    expect(header.text).toContain("\$|\$");
  });

  it("finds the Technical Skills rows, not the earlier Education table", () => {
    const rows = extractSkillRows(REAL_RESUME_TEX);
    expect(rows.length).toBeGreaterThanOrEqual(8); // 9 rows total, all but at most one recognized
    expect(rows.some((r) => r.text.includes("TypeScript"))).toBe(true);
    expect(rows.some((r) => r.prefix.includes("Testing"))).toBe(true); // escaped-& category now recognized
  });

  it("full splice-only pipeline (bullets + header + skill rows) round-trips with validateStructure passing", () => {
    const bullets = extractBullets(REAL_RESUME_TEX);
    const bulletRewrites = bullets.map((b) => ({ id: b.id, text: `Rewritten: ${b.text}` }));
    const { tex: texAfterBullets, fallbackIds } = reconstructWithBullets(REAL_RESUME_TEX, bullets, bulletRewrites);
    expect(fallbackIds).toEqual([]);

    const header = extractHeaderLine(texAfterBullets);
    const skillRows = extractSkillRows(texAfterBullets);
    const headerResolved = resolveHeaderText(header, "BACKEND ENGINEER $|$ NODE.JS $\\cdot$ REACT");

    const replacements = [
      buildHeaderReplacement(header, headerResolved.finalText),
      ...skillRows.map((row) => buildSkillRowReplacement(row, `Rewritten: ${row.text}`)),
    ];
    const finalTex = applyFieldReplacements(texAfterBullets, replacements);

    const result = validateStructure(REAL_RESUME_TEX, finalTex);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });
});
