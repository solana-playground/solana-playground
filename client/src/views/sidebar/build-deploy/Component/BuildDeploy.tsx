import styled from "styled-components";

import Build from "./Build";
import Deploy from "./Deploy";
import ProjectSettings from "./ProjectSettings";

const BuildDeploy = () => (
  <Wrapper>
    <Build />
    <Deploy />
    <ProjectSettings />
  </Wrapper>
);

const Wrapper = styled.div`
  padding: 1.5rem;
`;

export default BuildDeploy;
